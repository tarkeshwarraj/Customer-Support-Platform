-- Client messenger tests (pgTAP).
-- Run with: npx supabase test db
--
-- Fixture: four clients (Alice, Bob, Carol, Dave). Alice/Bob become friends and
-- chat; Carol and Dave must never see or write that conversation.

begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, email, raw_user_meta_data)
values
  ('20000000-0000-4000-8000-000000000001', 'alice@test.dev', '{"full_name":"Alice","username":"alice"}'),
  ('20000000-0000-4000-8000-000000000002', 'bob@test.dev',   '{"full_name":"Bob","username":"bob"}'),
  ('20000000-0000-4000-8000-000000000003', 'carol@test.dev', '{"full_name":"Carol","username":"carol"}'),
  ('20000000-0000-4000-8000-000000000004', 'dave@test.dev',  '{"full_name":"Dave","username":"dave"}');

update public.profiles set phone = '+91 90000 11111' where id = '20000000-0000-4000-8000-000000000002';

create temp table ctx_ids (request_id uuid, thread_id uuid);
grant all on ctx_ids to authenticated;

-- ---------------------------------------------------------------------------
-- Alice: discovery + sending a request
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text,
  true
);

select lives_ok(
  $$ select public.send_friend_request('20000000-0000-4000-8000-000000000002') $$,
  'alice can send a friend request to bob'
);

insert into ctx_ids (request_id)
select id from public.friend_requests
where requester_id = '20000000-0000-4000-8000-000000000001';

select is(
  (select count(*)::int from public.friend_requests),
  1,
  'alice sees her outgoing request'
);

select is(
  (select user_id from public.search_people('bob')),
  '20000000-0000-4000-8000-000000000002'::uuid,
  'alice finds bob by name'
);

select is(
  (select user_id from public.search_people('bob@test.dev')),
  '20000000-0000-4000-8000-000000000002'::uuid,
  'alice finds bob by exact email'
);

select is(
  (select user_id from public.search_people('11111')),
  '20000000-0000-4000-8000-000000000002'::uuid,
  'alice finds bob by phone digits'
);

select is(
  (select count(*)::int from public.search_people('alice') where user_id = '20000000-0000-4000-8000-000000000001'),
  0,
  'search never returns yourself'
);

select is(
  (select count(*)::int from public.suggested_people() where user_id = '20000000-0000-4000-8000-000000000002'),
  0,
  'suggestions exclude people with a pending request'
);

reset role;

-- ---------------------------------------------------------------------------
-- Carol: cannot see the request; discovery still works
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.friend_requests),
  0,
  'carol cannot see alice/bob friend requests'
);

select is(
  (select relation from public.search_people('bob')),
  'none',
  'carol sees bob as a stranger'
);

reset role;

-- ---------------------------------------------------------------------------
-- Bob accepts -> friendship + thread
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text,
  true
);

select lives_ok(
  $$ select public.respond_friend_request((select request_id from ctx_ids), true) $$,
  'bob accepts the request'
);

select is(
  (select count(*)::int from public.friendships),
  1,
  'accepting creates a friendship'
);

select is(
  (select count(*)::int from public.dm_threads),
  1,
  'accepting creates a dm thread'
);

update ctx_ids set thread_id = (select id from public.dm_threads);

select lives_ok(
  $$ insert into public.dm_messages (thread_id, sender_id, body)
     values ((select thread_id from ctx_ids), '20000000-0000-4000-8000-000000000002', 'hi alice') $$,
  'bob can message alice'
);

reset role;

-- ---------------------------------------------------------------------------
-- Alice replies; leaderboard of unread
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text,
  true
);

select lives_ok(
  $$ insert into public.dm_messages (thread_id, sender_id, body)
     values ((select thread_id from ctx_ids), '20000000-0000-4000-8000-000000000001', 'hi bob') $$,
  'alice can message bob'
);

select is(
  (select count(*)::int from public.list_dm_threads()),
  1,
  'alice lists one dm thread'
);

select is(
  (select unread_count from public.list_dm_threads()),
  1,
  'unread count is one (bob message)'
);

reset role;

-- ---------------------------------------------------------------------------
-- Carol/Dave: no access to the thread
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.dm_threads),
  0,
  'carol cannot see the thread'
);

select is(
  (select count(*)::int from public.dm_messages),
  0,
  'carol cannot read dm messages'
);

select throws_ok(
  $$ insert into public.dm_messages (thread_id, sender_id, body)
     values ((select thread_id from ctx_ids), '20000000-0000-4000-8000-000000000003', 'sneaky') $$,
  '42501',
  null,
  'carol cannot write into the thread'
);

reset role;

set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text,
  true
);

select throws_ok(
  $$ select public.get_or_create_dm_thread('20000000-0000-4000-8000-000000000001') $$,
  'P0001',
  'You can only chat with friends',
  'dave cannot open a dm with a non-friend'
);

reset role;

-- ---------------------------------------------------------------------------
-- Public view + username rules
-- ---------------------------------------------------------------------------
select hasnt_column('public', 'public_profiles', 'email', 'public_profiles hides email');
select hasnt_column('public', 'public_profiles', 'phone', 'public_profiles hides phone');

select throws_ok(
  $$ update public.profiles set username = 'bob' where id = '20000000-0000-4000-8000-000000000001' $$,
  '23505',
  null,
  'usernames are unique case-insensitively'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '20000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text,
  true
);

select is(
  public.is_username_available('bob'),
  false,
  'taken username is unavailable'
);

select is(
  public.is_username_available('alice'),
  true,
  'your own username stays available'
);

reset role;

-- ---------------------------------------------------------------------------
-- Push queue got the three event kinds
-- ---------------------------------------------------------------------------
select is(
  (
    select count(distinct kind)::int
    from public.notification_queue
    where kind in ('friend_request', 'friend_accepted', 'dm_message')
  ),
  3,
  'friend + dm events are queued for push'
);

select * from finish();

rollback;
