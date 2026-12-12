-- 0002_functions.sql
-- Access helpers, triggers and RPCs.
-- All helpers are SECURITY DEFINER so they can read profiles without
-- recursively triggering the RLS policies that use them.

-- Safe text -> uuid cast (used by storage policies on file paths)
create or replace function public.try_uuid(p_value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_value::uuid;
exception
  when others then
    return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Role / team helpers
-- ---------------------------------------------------------------------------
create or replace function public.my_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid());
$$;

-- Effective team id:
--   manager -> their own id
--   staff   -> their manager
--   client  -> their assigned manager
create or replace function public.my_team_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select case
    when p.role = 'manager' then p.id
    when p.role in ('staff', 'client') then p.manager_id
    else null
  end
  from public.profiles p
  where p.id = (select auth.uid());
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.role = 'admin' from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

create or replace function public.am_i_blocked()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.blocked_at is not null from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

create or replace function public.can_view_conversation(p_conversation uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.conversations c
    where c.id = p_conversation
      and (
        public.is_admin()
        or c.client_id = (select auth.uid())
        or (
          c.manager_id is not null
          and c.manager_id = public.my_team_id()
          and public.my_role() in ('manager', 'staff')
        )
      )
  );
$$;

create or replace function public.can_view_client(p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_client
      and (
        public.is_admin()
        or p.id = (select auth.uid())
        or (p.manager_id = public.my_team_id() and public.my_role() in ('manager', 'staff'))
      )
  );
$$;

create or replace function public.can_manage_broadcast(p_broadcast uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.broadcasts b
    join public.profiles p on p.id = b.sender_id
    where b.id = p_broadcast
      and (
        public.is_admin()
        or b.sender_id = (select auth.uid())
        or (
          public.my_role() in ('manager', 'staff')
          and (p.manager_id = public.my_team_id() or p.id = public.my_team_id())
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- New auth user -> profile (always a client; staff/manager/admin are promoted
-- afterwards by a service-role flow, never by user-controlled metadata)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, phone, full_name)
  values (
    new.id,
    new.email,
    new.phone,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Assign a manager to every new client: least-load round robin.
-- Runs on profiles insert (signup) and can be re-run manually by admins.
-- ---------------------------------------------------------------------------
create or replace function public.assign_manager_on_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'client' and new.manager_id is null then
    select m.id
    into new.manager_id
    from public.profiles m
    where m.role = 'manager'
      and m.is_active
      and m.blocked_at is null
    order by (
      select count(*)
      from public.profiles c
      where c.manager_id = m.id and c.role = 'client'
    ) asc,
    random()
    limit 1;
  end if;
  return new;
end;
$$;

create trigger profiles_assign_manager
before insert on public.profiles
for each row execute function public.assign_manager_on_profile_insert();

-- ---------------------------------------------------------------------------
-- Guard profile updates: role escalation, blocking, team boundaries
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.user_role := public.my_role();
begin
  -- service role / direct SQL (no end-user JWT): trust the operator
  if (select auth.uid()) is null then
    return new;
  end if;

  if actor is null then
    raise exception 'Profile missing for authenticated user';
  end if;

  if new.role is distinct from old.role and actor is distinct from 'admin' then
    raise exception 'Only admins can change roles';
  end if;

  if new.manager_id is distinct from old.manager_id and actor not in ('admin', 'manager') then
    raise exception 'Only admins or managers can reassign users';
  end if;

  if new.blocked_at is distinct from old.blocked_at and actor not in ('admin', 'manager') then
    raise exception 'Only admins or managers can block clients';
  end if;

  if actor = 'manager'
     and old.id <> (select auth.uid())
     and (
       old.manager_id is distinct from (select auth.uid())
       or new.manager_id is distinct from (select auth.uid())
     ) then
    raise exception 'Managers can only manage their own team';
  end if;

  return new;
end;
$$;

create trigger profiles_guard_update
before update on public.profiles
for each row execute function public.guard_profile_update();

-- ---------------------------------------------------------------------------
-- Audit profile changes
-- ---------------------------------------------------------------------------
create or replace function public.audit_profile_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.blocked_at is distinct from old.blocked_at then
    insert into public.audit_logs (actor_id, action, target_type, target_id, meta)
    values (
      (select auth.uid()),
      case when new.blocked_at is null then 'client.unblocked' else 'client.blocked' end,
      'profile',
      new.id::text,
      jsonb_build_object('blocked_at', new.blocked_at, 'blocked_by', new.blocked_by)
    );
  end if;

  if new.role is distinct from old.role then
    insert into public.audit_logs (actor_id, action, target_type, target_id, meta)
    values (
      (select auth.uid()),
      'profile.role_changed',
      'profile',
      new.id::text,
      jsonb_build_object('from', old.role, 'to', new.role)
    );
  end if;

  if new.manager_id is distinct from old.manager_id then
    insert into public.audit_logs (actor_id, action, target_type, target_id, meta)
    values (
      (select auth.uid()),
      'profile.manager_changed',
      'profile',
      new.id::text,
      jsonb_build_object('from', old.manager_id, 'to', new.manager_id)
    );
  end if;

  return new;
end;
$$;

create trigger profiles_audit_changes
after update on public.profiles
for each row execute function public.audit_profile_changes();

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------
create or replace function public.set_conversation_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.manager_id is null then
    select p.manager_id
    into new.manager_id
    from public.profiles p
    where p.id = new.client_id;
  end if;
  return new;
end;
$$;

create trigger conversations_set_manager
before insert on public.conversations
for each row execute function public.set_conversation_manager();

create or replace function public.on_conversation_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at = now();
  elsif new.status <> 'closed' then
    new.closed_at = null;
  end if;
  return new;
end;
$$;

create trigger conversations_status_change
before update of status on public.conversations
for each row execute function public.on_conversation_status_change();

create or replace function public.guard_conversation_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.user_role := public.my_role();
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.client_id is distinct from old.client_id then
    raise exception 'Conversation client cannot be changed';
  end if;

  if new.manager_id is distinct from old.manager_id and actor is distinct from 'admin' then
    raise exception 'Only admins can move a conversation to another team';
  end if;

  if new.assigned_staff_id is distinct from old.assigned_staff_id
     and actor = 'staff'
     and not (
       old.assigned_staff_id is null
       and new.assigned_staff_id = (select auth.uid())
     ) then
    raise exception 'Staff can only claim unassigned conversations';
  end if;

  return new;
end;
$$;

create trigger conversations_guard_update
before update on public.conversations
for each row execute function public.guard_conversation_update();

-- ---------------------------------------------------------------------------
-- Messages: bump the conversation and enqueue a push notification
-- ---------------------------------------------------------------------------
create or replace function public.on_message_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversation public.conversations;
begin
  update public.conversations
  set last_message_at = new.created_at
  where id = new.conversation_id
  returning * into v_conversation;

  insert into public.notification_queue (kind, payload)
  values (
    'new_message',
    jsonb_build_object(
      'message_id', new.id,
      'conversation_id', new.conversation_id,
      'sender_id', new.sender_id,
      'client_id', v_conversation.client_id,
      'manager_id', v_conversation.manager_id,
      'preview', left(coalesce(new.body, ''), 120)
    )
  );

  return new;
end;
$$;

create trigger messages_on_created
after insert on public.messages
for each row execute function public.on_message_created();

-- ---------------------------------------------------------------------------
-- RPCs used by the apps
-- ---------------------------------------------------------------------------

-- Atomic claim: only the first staff member to call it gets the conversation.
create or replace function public.claim_conversation(p_conversation uuid)
returns public.conversations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result public.conversations;
begin
  update public.conversations c
  set assigned_staff_id = (select auth.uid()),
      status = 'claimed'
  where c.id = p_conversation
    and c.assigned_staff_id is null
    and c.status in ('open', 'pending')
    and (public.is_admin() or c.manager_id = public.my_team_id())
    and public.my_role() in ('admin', 'manager', 'staff')
  returning * into v_result;

  if not found then
    raise exception 'Conversation is already claimed or not accessible';
  end if;

  return v_result;
end;
$$;

create or replace function public.mark_conversation_read(p_conversation uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.messages m
  set read_at = now()
  where m.conversation_id = p_conversation
    and m.sender_id <> (select auth.uid())
    and m.read_at is null
    and public.can_view_conversation(p_conversation);
$$;

-- Client opens the chat: returns the active conversation, creating one if needed.
create or replace function public.get_or_create_my_conversation()
returns public.conversations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_conversation public.conversations;
begin
  select * into v_profile
  from public.profiles
  where id = (select auth.uid());

  if v_profile.id is null then
    raise exception 'Not authenticated';
  end if;

  if v_profile.role <> 'client' then
    raise exception 'Only clients can start support conversations';
  end if;

  select * into v_conversation
  from public.conversations
  where client_id = v_profile.id
    and status <> 'closed'
  order by created_at desc
  limit 1;

  if v_conversation.id is null then
    insert into public.conversations (client_id, manager_id)
    values (v_profile.id, v_profile.manager_id)
    returning * into v_conversation;
  end if;

  return v_conversation;
end;
$$;

create or replace function public.close_conversation(p_conversation uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.conversations c
  set status = 'closed'
  where c.id = p_conversation
    and public.can_view_conversation(p_conversation);
$$;

-- ---------------------------------------------------------------------------
-- Grants: authenticated users get the helpers/RPCs, anon gets nothing.
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon;
grant execute on all functions in schema public to authenticated;
grant execute on all functions in schema public to service_role;
