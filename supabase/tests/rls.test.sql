-- RLS test suite (pgTAP).
-- Run with: npx supabase test db
--
-- Fixture hierarchy:
--   admin
--   Manager A -> Staff A, Client A
--   Manager B -> Staff B, Client B

begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  ('00000000-0000-4000-8000-000000000001', 'admin@test.dev',     '{"full_name":"Admin"}'),
  ('00000000-0000-4000-8000-000000000002', 'manager-a@test.dev', '{"full_name":"Manager A"}'),
  ('00000000-0000-4000-8000-000000000003', 'staff-a@test.dev',   '{"full_name":"Staff A"}'),
  ('00000000-0000-4000-8000-000000000004', 'client-a@test.dev',  '{"full_name":"Client A"}'),
  ('00000000-0000-4000-8000-000000000005', 'manager-b@test.dev', '{"full_name":"Manager B"}'),
  ('00000000-0000-4000-8000-000000000006', 'staff-b@test.dev',   '{"full_name":"Staff B"}'),
  ('00000000-0000-4000-8000-000000000007', 'client-b@test.dev',  '{"full_name":"Client B"}');

-- The auth trigger created every profile as a client; promote them now.
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000001';
update public.profiles set role = 'manager' where id in (
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000005'
);
update public.profiles
set role = 'staff', manager_id = '00000000-0000-4000-8000-000000000002'
where id = '00000000-0000-4000-8000-000000000003';
update public.profiles
set role = 'staff', manager_id = '00000000-0000-4000-8000-000000000005'
where id = '00000000-0000-4000-8000-000000000006';
update public.profiles
set manager_id = '00000000-0000-4000-8000-000000000002'
where id = '00000000-0000-4000-8000-000000000004';
update public.profiles
set manager_id = '00000000-0000-4000-8000-000000000005'
where id = '00000000-0000-4000-8000-000000000007';

insert into public.conversations (id, client_id, manager_id)
values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000005');

insert into public.messages (conversation_id, sender_id, body)
values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'hello from client A'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000007', 'hello from client B');

-- ---------------------------------------------------------------------------
-- Staff A: only their manager's team
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.conversations),
  1,
  'staff A sees exactly their team conversation'
);

select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-4000-8000-000000000007'),
  0,
  'staff A cannot see client B profile'
);

select lives_ok(
  $$ update public.profiles set blocked_at = now() where id = '00000000-0000-4000-8000-000000000004' $$,
  'staff block attempt does not raise (row is filtered by RLS)'
);

select is(
  (select blocked_at from public.profiles where id = '00000000-0000-4000-8000-000000000004'),
  null::timestamptz,
  'staff A cannot block a client'
);

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000003' $$,
  'Only admins can change roles',
  'staff cannot promote themselves'
);

reset role;

-- ---------------------------------------------------------------------------
-- Manager A: own team only, can block their clients
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text,
  true
);

select lives_ok(
  $$ update public.profiles set blocked_at = now() where id = '00000000-0000-4000-8000-000000000004' $$,
  'manager A can block their own client'
);

select is(
  (select count(*)::int from public.profiles where id = '00000000-0000-4000-8000-000000000006'),
  0,
  'manager A cannot see staff B'
);

reset role;

-- ---------------------------------------------------------------------------
-- Admin: everything
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.conversations),
  2,
  'admin sees every conversation'
);

select is(
  (select count(*)::int from public.profiles where role in ('manager', 'staff')),
  4,
  'admin sees all managers and staff'
);

reset role;

-- ---------------------------------------------------------------------------
-- Client A: only their own data
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.conversations),
  1,
  'client A sees only their conversation'
);

select is(
  (select count(*)::int from public.messages),
  1,
  'client A sees only their messages'
);

select is(
  (select count(*)::int from public.messages where body like '%client B%'),
  0,
  'client A cannot read client B messages'
);

reset role;

-- ---------------------------------------------------------------------------
-- Settings are admin-only
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text,
  true
);

select is(
  (select count(*)::int from public.settings),
  0,
  'manager cannot read settings'
);

reset role;

select * from finish();

rollback;
