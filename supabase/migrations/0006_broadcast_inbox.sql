-- 0006_broadcast_inbox.sql
-- Clients can read broadcasts that were sent to them (announcement inbox).
-- A SECURITY DEFINER helper avoids recursive RLS between broadcasts and
-- broadcast_recipients.

create or replace function public.is_broadcast_recipient(p_broadcast uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.broadcast_recipients br
    where br.broadcast_id = p_broadcast
      and br.client_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_broadcast_recipient(uuid) from public, anon;
grant execute on function public.is_broadcast_recipient(uuid) to authenticated, service_role;

drop policy "broadcasts_select_scope" on public.broadcasts;

create policy "broadcasts_select_scope"
on public.broadcasts
for select
to authenticated
using (
  public.can_manage_broadcast(id)
  or public.is_broadcast_recipient(id)
);
