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
   `broadcast_recipients` rows, writes an announcement message per client and
   pushes notifications in chunks (default 100 per request, retries on failure).
3. Clients see it in the announcements inbox and as a push.

## Email / SMTP

- Admin page "Email Settings" writes SMTP config to `settings` (secret value in
  Supabase Vault) and can send a test email via the `send-email` Edge Function.
- Until configured, Supabase Auth email confirmation stays disabled so signup is
  direct. Cloudflare Turnstile + rate limits protect against abusive signups.

## Deployment topology (keeps the 1 GB Oracle box light)

| Workload | Runs on |
|---|---|
| Postgres, Auth, Realtime, Storage, Edge Functions | Supabase Cloud |
| Admin web console | Vercel |
| Mobile builds / OTA updates | Expo EAS (Android can build locally) |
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
