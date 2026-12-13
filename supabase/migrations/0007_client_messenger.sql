-- 0007_client_messenger.sql
-- Client-to-client messenger: usernames, friend requests, friendships and DMs.
--
-- Support conversations stay in `conversations`; direct chats live in their own
-- tables so the support RLS/team model is untouched.

-- New push kinds (added here, used by triggers in 0008 - enum values cannot be
-- referenced in the same transaction they are added).
alter type public.notification_kind add value if not exists 'dm_message';
alter type public.notification_kind add value if not exists 'friend_request';
alter type public.notification_kind add value if not exists 'friend_accepted';

-- ---------------------------------------------------------------------------
-- Profiles: public handle + short bio
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists username text,
  add column if not exists bio text;

create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username))
  where username is not null;

alter table public.profiles
  drop constraint if exists profiles_username_format;
alter table public.profiles
  add constraint profiles_username_format
  check (username is null or username ~ '^[a-z0-9_]{3,20}$');

-- ---------------------------------------------------------------------------
-- Friend requests (one pending request per pair, in either direction)
-- ---------------------------------------------------------------------------
create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friend_requests_not_self check (requester_id <> addressee_id)
);

create unique index friend_requests_pending_pair_idx
  on public.friend_requests (
    least(requester_id, addressee_id),
    greatest(requester_id, addressee_id)
  )
  where status = 'pending';

create index friend_requests_requester_idx
  on public.friend_requests (requester_id, status);
create index friend_requests_addressee_idx
  on public.friend_requests (addressee_id, status);

-- ---------------------------------------------------------------------------
-- Friendships: canonical pair (user_a < user_b)
-- ---------------------------------------------------------------------------
create table public.friendships (
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  constraint friendships_ordered check (user_a < user_b)
);

create index friendships_user_b_idx on public.friendships (user_b);

-- ---------------------------------------------------------------------------
-- Direct message threads: canonical pair, one thread per friendship
-- ---------------------------------------------------------------------------
create table public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (user_a, user_b),
  constraint dm_threads_ordered check (user_a < user_b)
);

create index dm_threads_user_a_idx on public.dm_threads (user_a, last_message_at desc);
create index dm_threads_user_b_idx on public.dm_threads (user_b, last_message_at desc);

create table public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index dm_messages_thread_created_idx
  on public.dm_messages (thread_id, created_at);

-- ---------------------------------------------------------------------------
-- Public profile view: safe columns for any signed-in user. The view is owned
-- by the migration role and therefore bypasses profiles RLS - it intentionally
-- exposes only non-sensitive fields (never email/phone).
-- ---------------------------------------------------------------------------
create or replace view public.public_profiles as
select
  p.id,
  p.full_name,
  p.username,
  p.avatar_url,
  p.bio,
  p.role,
  p.created_at
from public.profiles p
where p.is_active and p.blocked_at is null;

comment on view public.public_profiles is
  'Safe, signed-in-user-visible profile fields. Never expose email/phone here.';
