-- 0003_rls.sql
-- Row Level Security: the real security boundary of the hierarchy.
--   admin   -> everything
--   manager -> own team (clients + staff where manager_id = self)
--   staff   -> own team only (manager_id = their manager)
--   client  -> themselves and their own conversations

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.push_tokens enable row level security;
alter table public.broadcasts enable row level security;
alter table public.broadcast_recipients enable row level security;
alter table public.notification_queue enable row level security;
alter table public.settings enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create policy "profiles_select_scope"
on public.profiles
for select
to authenticated
using (
  public.is_admin()
  or id = (select auth.uid())
  -- manager/staff see their team (clients + teammates)
  or (public.my_role() in ('manager', 'staff') and manager_id = public.my_team_id())
  -- clients see their manager and that manager's staff (chat sender names)
  or (
    public.my_role() = 'client'
    and role in ('manager', 'staff')
    and (id = public.my_team_id() or manager_id = public.my_team_id())
  )
);

create policy "profiles_update_self_or_team"
on public.profiles
for update
to authenticated
using (
  id = (select auth.uid())
  or public.is_admin()
  or (public.my_role() = 'manager' and manager_id = (select auth.uid()))
)
with check (
  id = (select auth.uid())
  or public.is_admin()
  or (public.my_role() = 'manager' and manager_id = (select auth.uid()))
);

create policy "profiles_delete_admin"
on public.profiles
for delete
to authenticated
using (public.is_admin());

-- No insert policy: profiles are created by the auth trigger or service role.

-- ---------------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------------
create policy "conversations_select_scope"
on public.conversations
for select
to authenticated
using (
  public.is_admin()
  or client_id = (select auth.uid())
  or (public.my_role() in ('manager', 'staff') and manager_id = public.my_team_id())
);

create policy "conversations_insert_scope"
on public.conversations
for insert
to authenticated
with check (
  public.is_admin()
  or (
    client_id = (select auth.uid())
    and public.my_role() = 'client'
    and status = 'open'
  )
  or (
    public.my_role() in ('manager', 'staff')
    and manager_id = public.my_team_id()
    and public.can_view_client(client_id)
  )
);

create policy "conversations_update_scope"
on public.conversations
for update
to authenticated
using (
  public.is_admin()
  or (public.my_role() in ('manager', 'staff') and manager_id = public.my_team_id())
)
with check (
  public.is_admin()
  or (public.my_role() in ('manager', 'staff') and manager_id = public.my_team_id())
);

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create policy "messages_select_scope"
on public.messages
for select
to authenticated
using (public.can_view_conversation(conversation_id));

create policy "messages_insert_scope"
on public.messages
for insert
to authenticated
with check (
  sender_id = (select auth.uid())
  and not public.am_i_blocked()
  and public.can_view_conversation(conversation_id)
  and exists (
    select 1
    from public.conversations c
    where c.id = messages.conversation_id
      and c.status <> 'closed'
      and (
        public.is_admin()
        or c.client_id = (select auth.uid())
        or (public.my_role() = 'manager' and c.manager_id = (select auth.uid()))
        or (
          public.my_role() = 'staff'
          and c.manager_id = public.my_team_id()
          and (c.assigned_staff_id is null or c.assigned_staff_id = (select auth.uid()))
        )
      )
  )
);

-- No update/delete policy: read receipts go through mark_conversation_read().

-- ---------------------------------------------------------------------------
-- push_tokens
-- ---------------------------------------------------------------------------
create policy "push_tokens_own"
on public.push_tokens
for all
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- broadcasts
-- ---------------------------------------------------------------------------
create policy "broadcasts_select_scope"
on public.broadcasts
for select
to authenticated
using (public.can_manage_broadcast(id));

create policy "broadcasts_insert_staff"
on public.broadcasts
for insert
to authenticated
with check (
  sender_id = (select auth.uid())
  and public.my_role() in ('admin', 'manager', 'staff')
);

-- ---------------------------------------------------------------------------
-- broadcast_recipients (fan-out is done by the service role Edge Function)
-- ---------------------------------------------------------------------------
create policy "broadcast_recipients_select_scope"
on public.broadcast_recipients
for select
to authenticated
using (
  client_id = (select auth.uid())
  or public.can_manage_broadcast(broadcast_id)
);

create policy "broadcast_recipients_mark_read"
on public.broadcast_recipients
for update
to authenticated
using (client_id = (select auth.uid()))
with check (client_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- notification_queue: service role only (admin can inspect)
-- ---------------------------------------------------------------------------
create policy "notification_queue_admin_select"
on public.notification_queue
for select
to authenticated
using (public.is_admin());

-- ---------------------------------------------------------------------------
-- settings: admin only
-- ---------------------------------------------------------------------------
create policy "settings_admin_all"
on public.settings
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- audit_logs: admin only (written by SECURITY DEFINER triggers)
-- ---------------------------------------------------------------------------
create policy "audit_logs_admin_select"
on public.audit_logs
for select
to authenticated
using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Table grants. RLS still applies on top.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;
grant select, insert on public.broadcasts to authenticated;
grant select, update on public.broadcast_recipients to authenticated;
grant select on public.notification_queue to authenticated;
grant select, insert, update, delete on public.settings to authenticated;
grant select on public.audit_logs to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- Defense in depth: anonymous visitors never touch application tables.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
