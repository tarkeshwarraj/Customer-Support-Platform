# Architecture

## Hierarchy and access

```
Admin
  └─ Manager (team owner)
       └─ Staff (belong to one manager)
            └─ Clients (assigned to one manager)
```

- `profiles.manager_id` is the link:
  - staff -> their manager
  - client -> the manager responsible for them
  - manager -> `null` (their team is identified by their own id)
- `conversations.manager_id` is denormalized from the client so RLS can filter
  conversations by team without extra joins.
- Postgres RLS is the security boundary. The UI only mirrors it.

Key rules enforced in the database:

| Rule | Where |
|---|---|
| Staff see only their manager's clients/conversations | `0003_rls.sql`, `can_view_conversation()` |
| Staff cannot block clients | RLS + `guard_profile_update()` trigger |
| Managers only manage their own team | RLS + trigger |
| Admins can do everything | RLS |
| Clients see only themselves and their conversations | RLS |
| Self-signup is always a client | `handle_new_user()` trigger |
| Staff can only claim unassigned conversations | `claim_conversation()` RPC + `guard_conversation_update()` |

## Client -> manager assignment

Default strategy: **least-load round robin** on signup (`assign_manager_on_profile_insert`):
pick the active manager with the fewest assigned clients.

Scale path (when there are many managers):

1. `teams` table: manager owns one or more teams, staff belong to teams.
2. Strategy setting in `settings.assignment`: `least_load`, `round_robin`, `skill`, `region`, `manual`.
3. Skills/tags (billing, orders, technical) and client language/region.
4. Overflow queue with SLA timer: if a team is offline or a chat is unanswered for
   N minutes, escalate to the manager, then to the admin.
5. Admin console supports manual reassignment (audited in `audit_logs`).

## Chat flow

1. Client opens the chat -> `get_or_create_my_conversation()` RPC returns/creates
   the active conversation.
2. Client sends a message -> row in `messages` (RLS checks ownership).
3. Trigger `on_message_created()` bumps `conversations.last_message_at` and
   inserts a `new_message` row into `notification_queue`.
4. The **push Edge Function** drains the queue: if the sender is a client, it
   notifies every staff/manager device of the team; if the sender is support
   staff, it notifies the client. Expo Push -> FCM/APNs.
5. Any staff member can open the conversation and call `claim_conversation()`.
   The update is atomic - the first claim wins, everyone else sees who handles it.
6. Realtime subscriptions deliver new messages to open apps.

## Broadcast flow

1. Admin/manager/staff composes a broadcast.
2. The **broadcast Edge Function** (service role) resolves the audience
   (admin: all clients, manager/staff: their team), creates `broadcasts` +
   `broadcast_recipients` rows and queues one push per client in chunks
   (default 100 per request, retries on failure).
3. Clients receive a push. The `broadcast_recipients` rows are stored for a
   future in-app announcements screen (not built yet).

## Client messenger (client <-> client)

Support chat stays in `conversations`; direct chats use their own tables so the
team model is untouched.

| Table / view | Purpose |
|---|---|
| `public_profiles` (view) | Safe directory fields: name, username, avatar, bio, role. Never email/phone. |
| `friend_requests` | One pending request per pair (either direction). |
| `friendships` | Canonical pair (`user_a < user_b`) created on accept. |
| `dm_threads` | One thread per friendship; `last_message_at` for ordering. |
| `dm_messages` | Direct messages with `read_at` for unread counts. |

How it works:

1. **Discovery** - `search_people(query)` matches name, `@username`, exact email
   or phone digits. `suggested_people()` lists new clients you are not connected
   to yet, newest first (shown as `NEW` for accounts under 7 days old).
2. **Friend request** - `send_friend_request()` inserts a pending request and
   queues a `friend_request` push. The addressee accepts/declines with
   `respond_friend_request()`, which creates the friendship + DM thread and
   notifies the requester (`friend_accepted`).
3. **Chat** - messages insert into `dm_messages` only if the sender is a
   participant **and** the pair is still friends (RLS). A trigger bumps the
   thread and queues a `dm_message` push. Realtime delivers it instantly.
4. **Read state** - `mark_dm_read(thread)` stamps incoming messages; the chat
   list shows unread badges per thread.
5. **Profile** - clients edit name, `@username`, bio and phone, upload an avatar
   (public `avatars` bucket, `avatars/{uid}/{file}`), and change their password
   (current password re-checked first).
6. **Push deep links** - tapping a DM/request notification opens the matching
   chat or the People tab, including cold start.

Security notes:

- Friend requests and DMs are only visible to the two participants.
- `profiles` row updates stay guarded by `guard_profile_update()`: a client
  cannot promote themselves, reassign themselves, or block anyone.
- `public_profiles` hides email and phone; email search only matches an exact
  address, and phone search is a digit match.

## Web app (client messenger + staff console)

The Next.js app serves every role from one domain. Login sends the account to its
home route, and each route-group layout re-checks the role on the server:

| Route | Who | What |
|---|---|---|
| `/chats`, `/chat`, `/dm/[id]`, `/people`, `/profile` | client | Support chat, friend requests, direct messages, people search, profile/avatar/password |
| `/inbox`, `/conversation/[id]` | admin / manager / staff | Realtime conversation list, claim/reply/close support chats |
| `/dashboard`, `/users`, `/broadcast`, `/settings`, `/audit` | staff-like | Team management and admin console (settings/audit are admin-only) |

How it works:

- Server components handle auth (`@supabase/ssr` cookies) and the admin pages.
- Interactive chat uses a browser Supabase client that shares the same auth
  cookies, so realtime subscriptions and writes run as the signed-in user (RLS
  still enforces permissions).
- Sending from the web queues the same push notifications as the mobile app.
- Clients and staff share the support conversation tables; client-to-client DMs
  use the separate messenger tables, so the team model is unchanged.

Directory map:

```
apps/mobile          Expo app (all roles, role-based UI)
apps/web             Next.js app (client messenger + staff support console)
packages/shared      Types, permissions, constants
supabase/migrations  Schema, functions, RLS, storage, realtime
supabase/seed.sql    Local seed
docs/                This document
```

## Email / SMTP

- Admin page "Email Settings" writes SMTP config to `settings` (secret value in
  Supabase Vault) and can send a test email via the `send-email` Edge Function.
- Until configured, Supabase Auth email confirmation stays disabled so signup is
  direct. Cloudflare Turnstile + rate limits protect against abusive signups.

## Deployment topology (keeps the 1 GB Oracle box light)

| Workload | Runs on |
|---|---|
| Postgres, Auth, Realtime, Storage, Edge Functions | Supabase Cloud |
| Web app (client messenger + staff console) | Vercel || Mobile builds / OTA updates | Expo EAS (Android can build locally) |
| Push delivery | Expo Push (FCM + APNs) |
| Email | Resend / Brevo / SMTP (later) |
| Nightly database backup | Oracle server (optional, `pg_dump` + rclone) |

Nothing latency-critical or memory-heavy runs on the Oracle free server.

## Directory map

```
apps/mobile          Expo app (all roles, role-based UI)
apps/web             Next.js admin console
packages/shared      Types, permissions, constants
supabase/migrations  Schema, functions, RLS, storage, realtime
supabase/seed.sql    Local seed
docs/                This document
```
