-- Local seed data (runs after migrations on `supabase db reset`).
-- Auth users are not seeded here; use the app or the Supabase Studio to sign up,
-- then promote the first admin (see README).

insert into public.settings (key, value)
values
  ('smtp', '{}'::jsonb),
  ('assignment', '{"strategy": "least_load_round_robin"}'::jsonb),
  ('broadcast', '{"chunk_size": 100}'::jsonb)
on conflict (key) do nothing;
