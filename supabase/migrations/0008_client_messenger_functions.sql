-- 0008_client_messenger_functions.sql
-- RPCs, triggers, RLS and realtime for the client-to-client messenger.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.are_friends(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.friendships f
    where f.user_a = least(p_user_a, p_user_b)
      and f.user_b = greatest(p_user_a, p_user_b)
  );
$$;

create or replace function public.is_dm_participant(p_thread uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.dm_threads t
    where t.id = p_thread
      and (
        t.user_a = (select auth.uid())
        or t.user_b = (select auth.uid())
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- New auth user -> profile (now with an optional public username/phone)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, phone, full_name, username)
  values (
    new.id,
    new.email,
    nullif(btrim(new.raw_user_meta_data ->> 'phone'), ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    nullif(lower(btrim(new.raw_user_meta_data ->> 'username')), '')
  );
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Username availability (used before signup and while editing the profile)
-- ---------------------------------------------------------------------------
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    btrim(coalesce(p_username, '')) ~ '^[a-z0-9_]{3,20}$'
    and not exists (
      select 1
      from public.profiles p
      where lower(p.username) = lower(btrim(p_username))
        and p.id is distinct from coalesce((select auth.uid()), '00000000-0000-0000-0000-000000000000'::uuid)
    );
$$;

-- ---------------------------------------------------------------------------
-- Directory: search by name, username, exact email or phone digits
-- ---------------------------------------------------------------------------
create or replace function public.search_people(p_query text)
returns table (
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  bio text,
  relation text,
  request_id uuid,
  is_new boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id as user_id,
    p.full_name,
    p.username,
    p.avatar_url,
    p.bio,
    case
      when f.user_a is not null then 'friend'
      when fr.requester_id = (select auth.uid()) then 'outgoing'
      when fr.addressee_id = (select auth.uid()) then 'incoming'
      else 'none'
    end as relation,
    fr.id as request_id,
    p.created_at > now() - interval '7 days' as is_new
  from public.profiles p
  left join public.friendships f
    on f.user_a = least(p.id, (select auth.uid()))
   and f.user_b = greatest(p.id, (select auth.uid()))
  left join public.friend_requests fr
    on fr.status = 'pending'
   and (
     (fr.requester_id = p.id and fr.addressee_id = (select auth.uid()))
     or (fr.requester_id = (select auth.uid()) and fr.addressee_id = p.id)
   )
  where p.role = 'client'
    and p.id <> (select auth.uid())
    and p.is_active
    and p.blocked_at is null
    and length(btrim(coalesce(p_query, ''))) >= 2
    and (
      lower(coalesce(p.full_name, '')) like '%' || lower(btrim(p_query)) || '%'
      or lower(coalesce(p.username, '')) like '%' || lower(btrim(p_query)) || '%'
      or lower(coalesce(p.email, '')) = lower(btrim(p_query))
      or (
        regexp_replace(btrim(coalesce(p_query, '')), '\D', '', 'g') <> ''
        and regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')
            like '%' || regexp_replace(btrim(p_query), '\D', '', 'g') || '%'
      )
    )
  order by
    (lower(coalesce(p.username, '')) = lower(btrim(p_query))) desc,
    (lower(coalesce(p.full_name, '')) = lower(btrim(p_query))) desc,
    p.created_at desc
  limit 30;
$$;

-- ---------------------------------------------------------------------------
-- Discovery: newest clients you are not connected to yet
-- ---------------------------------------------------------------------------
create or replace function public.suggested_people(p_limit integer default 30)
returns table (
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  bio text,
  relation text,
  request_id uuid,
  is_new boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id as user_id,
    p.full_name,
    p.username,
    p.avatar_url,
    p.bio,
    'none'::text as relation,
    null::uuid as request_id,
    p.created_at > now() - interval '7 days' as is_new
  from public.profiles p
  where p.role = 'client'
    and p.id <> (select auth.uid())
    and p.is_active
    and p.blocked_at is null
    and not exists (
      select 1
      from public.friendships f
      where f.user_a = least(p.id, (select auth.uid()))
        and f.user_b = greatest(p.id, (select auth.uid()))
    )
    and not exists (
      select 1
      from public.friend_requests fr
      where fr.status = 'pending'
        and (
          (fr.requester_id = p.id and fr.addressee_id = (select auth.uid()))
          or (fr.requester_id = (select auth.uid()) and fr.addressee_id = p.id)
        )
    )
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
$$;

-- ---------------------------------------------------------------------------
-- Lists
-- ---------------------------------------------------------------------------
create or replace function public.list_friends()
returns table (
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  thread_id uuid,
  last_message_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id as user_id,
    p.full_name,
    p.username,
    p.avatar_url,
    t.id as thread_id,
    t.last_message_at
  from public.friendships f
  join public.profiles p
    on p.id = case
      when f.user_a = (select auth.uid()) then f.user_b
      else f.user_a
    end
  left join public.dm_threads t
    on t.user_a = f.user_a
   and t.user_b = f.user_b
  where (select auth.uid()) in (f.user_a, f.user_b)
  order by lower(coalesce(p.full_name, p.username, ''));
$$;

create or replace function public.list_friend_requests()
returns table (
  request_id uuid,
  direction text,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    fr.id as request_id,
    case
      when fr.requester_id = (select auth.uid()) then 'outgoing'
      else 'incoming'
    end as direction,
    p.id as user_id,
    p.full_name,
    p.username,
    p.avatar_url,
    fr.created_at
  from public.friend_requests fr
  join public.profiles p
    on p.id = case
      when fr.requester_id = (select auth.uid()) then fr.addressee_id
      else fr.requester_id
    end
  where fr.status = 'pending'
    and (select auth.uid()) in (fr.requester_id, fr.addressee_id)
  order by fr.created_at desc;
$$;

create or replace function public.list_dm_threads()
returns table (
  thread_id uuid,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  last_message text,
  last_message_at timestamptz,
  unread_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id as thread_id,
    p.id as user_id,
    p.full_name,
    p.username,
    p.avatar_url,
    (
      select m.body
      from public.dm_messages m
      where m.thread_id = t.id
      order by m.created_at desc
      limit 1
    ) as last_message,
    t.last_message_at,
    (
      select count(*)::integer
      from public.dm_messages m
      where m.thread_id = t.id
        and m.sender_id <> (select auth.uid())
        and m.read_at is null
    ) as unread_count
  from public.dm_threads t
  join public.profiles p
    on p.id = case
      when t.user_a = (select auth.uid()) then t.user_b
      else t.user_a
    end
  where (select auth.uid()) in (t.user_a, t.user_b)
  order by t.last_message_at desc;
$$;

-- ---------------------------------------------------------------------------
-- Friend request actions
-- ---------------------------------------------------------------------------
create or replace function public.send_friend_request(p_target uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_target public.profiles;
  v_request_id uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;
  if p_target = v_me then
    raise exception 'You cannot add yourself';
  end if;

  select * into v_target from public.profiles where id = p_target;
  if v_target.id is null
     or v_target.role <> 'client'
     or not v_target.is_active
     or v_target.blocked_at is not null then
    raise exception 'Person not found';
  end if;

  if public.are_friends(v_me, p_target) then
    raise exception 'You are already friends';
  end if;

  if exists (
    select 1
    from public.friend_requests fr
    where fr.status = 'pending'
      and (
        (fr.requester_id = v_me and fr.addressee_id = p_target)
        or (fr.requester_id = p_target and fr.addressee_id = v_me)
      )
  ) then
    raise exception 'A friend request is already pending';
  end if;

  insert into public.friend_requests (requester_id, addressee_id)
  values (v_me, p_target)
  returning id into v_request_id;

  return v_request_id;
end;
$$;

create or replace function public.respond_friend_request(p_request uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_request public.friend_requests;
  v_thread uuid;
  v_name text;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_request
  from public.friend_requests
  where id = p_request
    and addressee_id = v_me
    and status = 'pending'
  for update;

  if v_request.id is null then
    raise exception 'Friend request not found';
  end if;

  update public.friend_requests
  set status = case when p_accept then 'accepted' else 'declined' end,
      responded_at = now()
  where id = v_request.id;

  if not p_accept then
    return null;
  end if;

  insert into public.friendships (user_a, user_b)
  values (least(v_request.requester_id, v_me), greatest(v_request.requester_id, v_me))
  on conflict (user_a, user_b) do nothing;

  insert into public.dm_threads (user_a, user_b)
  values (least(v_request.requester_id, v_me), greatest(v_request.requester_id, v_me))
  on conflict (user_a, user_b) do update set user_a = excluded.user_a
  returning id into v_thread;

  select full_name into v_name from public.profiles where id = v_me;

  insert into public.notification_queue (kind, payload)
  values (
    'friend_accepted',
    jsonb_build_object(
      'recipient_id', v_request.requester_id,
      'accepter_id', v_me,
      'accepter_name', v_name,
      'thread_id', v_thread
    )
  );

  return v_thread;
end;
$$;

create or replace function public.get_or_create_dm_thread(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_thread uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;
  if p_other = v_me then
    raise exception 'Invalid conversation';
  end if;
  if not public.are_friends(v_me, p_other) then
    raise exception 'You can only chat with friends';
  end if;

  insert into public.dm_threads (user_a, user_b)
  values (least(v_me, p_other), greatest(v_me, p_other))
  on conflict (user_a, user_b) do update set user_a = excluded.user_a
  returning id into v_thread;

  return v_thread;
end;
$$;

create or replace function public.mark_dm_read(p_thread uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.dm_messages m
  set read_at = now()
  where m.thread_id = p_thread
    and m.sender_id <> (select auth.uid())
    and m.read_at is null
    and public.is_dm_participant(p_thread);
$$;

-- ---------------------------------------------------------------------------
-- Triggers: thread bump + push notifications
-- ---------------------------------------------------------------------------
create or replace function public.on_dm_message_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.dm_threads;
  v_recipient uuid;
  v_name text;
begin
  update public.dm_threads
  set last_message_at = new.created_at
  where id = new.thread_id
  returning * into v_thread;

  v_recipient := case
    when v_thread.user_a = new.sender_id then v_thread.user_b
    else v_thread.user_a
  end;

  select full_name into v_name from public.profiles where id = new.sender_id;

  insert into public.notification_queue (kind, payload)
  values (
    'dm_message',
    jsonb_build_object(
      'message_id', new.id,
      'thread_id', new.thread_id,
      'sender_id', new.sender_id,
      'recipient_id', v_recipient,
      'sender_name', v_name,
      'preview', left(new.body, 120)
    )
  );

  return new;
end;
$$;

create trigger dm_messages_on_created
after insert on public.dm_messages
for each row execute function public.on_dm_message_created();

create or replace function public.on_friend_request_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select full_name into v_name from public.profiles where id = new.requester_id;

  insert into public.notification_queue (kind, payload)
  values (
    'friend_request',
    jsonb_build_object(
      'request_id', new.id,
      'requester_id', new.requester_id,
      'recipient_id', new.addressee_id,
      'requester_name', v_name
    )
  );

  return new;
end;
$$;

create trigger friend_requests_on_created
after insert on public.friend_requests
for each row execute function public.on_friend_request_created();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.dm_threads enable row level security;
alter table public.dm_messages enable row level security;

create policy "friend_requests_select_participants"
on public.friend_requests
for select
to authenticated
using (
  requester_id = (select auth.uid())
  or addressee_id = (select auth.uid())
);

create policy "friend_requests_cancel_own"
on public.friend_requests
for delete
to authenticated
using (
  requester_id = (select auth.uid())
  and status = 'pending'
);

create policy "friendships_select_own"
on public.friendships
for select
to authenticated
using (
  user_a = (select auth.uid())
  or user_b = (select auth.uid())
);

create policy "dm_threads_select_participants"
on public.dm_threads
for select
to authenticated
using (
  user_a = (select auth.uid())
  or user_b = (select auth.uid())
);

create policy "dm_messages_select_participants"
on public.dm_messages
for select
to authenticated
using (public.is_dm_participant(thread_id));

create policy "dm_messages_insert_participants"
on public.dm_messages
for insert
to authenticated
with check (
  sender_id = (select auth.uid())
  and not public.am_i_blocked()
  and public.is_dm_participant(thread_id)
  and exists (
    select 1
    from public.dm_threads t
    join public.friendships f
      on f.user_a = t.user_a
     and f.user_b = t.user_b
    where t.id = dm_messages.thread_id
  )
);

-- ---------------------------------------------------------------------------
-- Grants (new objects only; existing grants from 0003 are untouched)
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;

grant execute on function public.are_friends(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_dm_participant(uuid) to authenticated, service_role;
grant execute on function public.search_people(text) to authenticated, service_role;
grant execute on function public.suggested_people(integer) to authenticated, service_role;
grant execute on function public.list_friends() to authenticated, service_role;
grant execute on function public.list_friend_requests() to authenticated, service_role;
grant execute on function public.list_dm_threads() to authenticated, service_role;
grant execute on function public.send_friend_request(uuid) to authenticated, service_role;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated, service_role;
grant execute on function public.get_or_create_dm_thread(uuid) to authenticated, service_role;
grant execute on function public.mark_dm_read(uuid) to authenticated, service_role;
grant execute on function public.is_username_available(text) to anon, authenticated, service_role;

grant select on public.public_profiles to authenticated, service_role;
grant select, delete on public.friend_requests to authenticated;
grant select on public.friendships to authenticated;
grant select on public.dm_threads to authenticated;
grant select, insert on public.dm_messages to authenticated;

revoke all on public.public_profiles from anon;
revoke all on public.friend_requests from anon;
revoke all on public.friendships from anon;
revoke all on public.dm_threads from anon;
revoke all on public.dm_messages from anon;

-- ---------------------------------------------------------------------------
-- Realtime (RLS is applied per subscriber)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.dm_messages;
alter publication supabase_realtime add table public.dm_threads;
alter publication supabase_realtime add table public.friend_requests;
