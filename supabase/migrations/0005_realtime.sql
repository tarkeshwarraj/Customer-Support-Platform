-- 0005_realtime.sql
-- Tables broadcast over Supabase Realtime (RLS is honored for each subscriber).

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.broadcasts;
