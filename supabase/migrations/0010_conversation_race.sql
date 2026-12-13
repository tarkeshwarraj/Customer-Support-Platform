-- 0010_conversation_race.sql
-- Make opening the support chat idempotent when two requests race.
--
-- The web client (and multiple tabs/devices) can call
-- `get_or_create_my_conversation()` concurrently. Both requests see no active
-- conversation, both insert, and `conversations_one_active_per_client` rejects
-- the loser with a unique violation (HTTP 409). Re-select after the conflict so
-- every caller receives the same conversation.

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
    begin
      insert into public.conversations (client_id, manager_id)
      values (v_profile.id, v_profile.manager_id)
      returning * into v_conversation;
    exception when unique_violation then
      select * into v_conversation
      from public.conversations
      where client_id = v_profile.id
        and status <> 'closed'
      order by created_at desc
      limit 1;
    end;
  end if;

  return v_conversation;
end;
$$;

grant execute on function public.get_or_create_my_conversation() to authenticated;
