-- 0001_schema.sql
-- Core schema for the customer support messenger.
-- Hierarchy: admin -> manager -> staff -> clients

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('admin', 'manager', 'staff', 'client');
create type public.conversation_status as enum ('open', 'claimed', 'pending', 'closed');
create type public.message_type as enum ('text', 'image', 'file', 'system');
create type public.broadcast_audience as enum ('all_clients', 'team');
create type public.notification_kind as enum ('new_message', 'broadcast', 'conversation_assigned');

-- ---------------------------------------------------------------------------
-- Profiles: application users. 1:1 with auth.users.
--   staff.manager_id  -> their manager
--   client.manager_id -> the manager responsible for them
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'client',
  full_name text,
  email text,
  phone text,
  avatar_url text,
  manager_id uuid references public.profiles (id) on delete set null,
  is_active boolean not null default true,
  blocked_at timestamptz,
  blocked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Application users. Staff and clients point at their manager via manager_id.';

create index profiles_role_idx on public.profiles (role);
create index profiles_manager_idx on public.profiles (manager_id);
create index profiles_blocked_idx on public.profiles (blocked_at) where blocked_at is not null;

-- ---------------------------------------------------------------------------
-- Conversations: one active (non-closed) conversation per client.
-- manager_id is denormalized from the client for fast team-scoped RLS.
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  manager_id uuid references public.profiles (id) on delete set null,
  assigned_staff_id uuid references public.profiles (id) on delete set null,
  status public.conversation_status not null default 'open',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create unique index conversations_one_active_per_client
  on public.conversations (client_id)
  where status <> 'closed';

create index conversations_manager_status_idx
  on public.conversations (manager_id, status, last_message_at desc);

create index conversations_staff_idx
  on public.conversations (assigned_staff_id)
  where assigned_staff_id is not null;

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  type public.message_type not null default 'text',
  body text,
  attachment_url text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint messages_body_or_attachment check (body is not null or attachment_url is not null)
);

create index messages_conversation_created_idx
  on public.messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Push tokens (Expo push tokens, one row per device)
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  expo_token text not null unique,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);

create index push_tokens_user_idx on public.push_tokens (user_id);

-- ---------------------------------------------------------------------------
-- Broadcasts
-- ---------------------------------------------------------------------------
create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null,
  audience public.broadcast_audience not null default 'team',
  created_at timestamptz not null default now()
);

create table public.broadcast_recipients (
  broadcast_id uuid not null references public.broadcasts (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key (broadcast_id, client_id)
);

create index broadcast_recipients_client_idx
  on public.broadcast_recipients (client_id);

-- ---------------------------------------------------------------------------
-- Notification queue: written by triggers, drained by the push Edge Function
-- (invoked on a schedule or right after insert). Keeps message inserts fast.
-- ---------------------------------------------------------------------------
create table public.notification_queue (
  id bigint generated always as identity primary key,
  kind public.notification_kind not null,
  payload jsonb not null,
  attempts integer not null default 0,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create index notification_queue_pending_idx
  on public.notification_queue (created_at)
  where processed_at is null;

-- ---------------------------------------------------------------------------
-- Settings (SMTP config, assignment strategy, ...). Secrets live in Vault and
-- are referenced by name here.
-- ---------------------------------------------------------------------------
create table public.settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Audit log (blocking, role changes, reassignment, ...)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id);
