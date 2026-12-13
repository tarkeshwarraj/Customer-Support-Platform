# Customer Support Messenger

Messenger + customer support platform with a four-level hierarchy:

```
Admin -> Manager -> Staff -> Clients
```

## Stack

| Layer | Technology |
|---|---|
| Mobile app (iOS + Android) | Expo / React Native (TypeScript) |
| Web app (clients + staff) | Next.js (TypeScript) |
| Database, Auth, Realtime, Storage, Functions | Supabase |
| Push notifications | Expo Push (FCM + APNs) |
| Email (later) | Resend / Brevo / SMTP configured in the admin console |
| Hosting | Supabase Cloud + Vercel + Expo EAS; the Oracle free server is optional (backups/worker only) |

## Repository layout

```
apps/
  mobile/          Expo app (clients, staff, managers, admin-lite)
  web/             Next.js app: client messenger + staff support console
packages/
  shared/          Shared TypeScript types, permissions, constants
supabase/
  migrations/      Schema, RLS policies, functions, triggers
  seed.sql         Local seed data
docs/
  architecture.md  Access model, flows, assignment strategy
```

## Access model (short version)

- Self-registration always creates a **client** account.
- Staff, manager and admin accounts are **invite-only** (created by an admin/manager through the service role).
- A client is assigned to a manager (`profiles.manager_id`). Staff can only see clients of **their own manager** - enforced in Postgres Row Level Security, not just UI.
- Only admin/manager can block clients. Staff cannot.
- Admin/manager/staff can broadcast (staff limited to their team's clients).
- Clients also get a real messenger: they can search other clients, send friend
  requests, and chat one-to-one. That is separate from the support conversation.
- Every role can use the website: clients get the messenger (support chat + DMs)
  and staff get the support inbox + admin console, so nobody has to install the app.

## Getting started

Prerequisites: Node 22+, pnpm, Docker Desktop, and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
# 1. install dependencies
pnpm install

# 2. initialize supabase (safe: keeps existing migrations)
supabase init

# 3. start the local stack (Postgres, Auth, Storage, Realtime, Studio)
supabase start

# 4. apply migrations + seed
supabase db reset

# 5. (optional) generate TypeScript types from the local DB
pnpm types:generate

# 6. run the test suites
pnpm test:db     # pgTAP RLS tests
pnpm test:e2e    # full flow through the real APIs (needs the stack running)
```

Local Studio: http://127.0.0.1:54323 - API: http://127.0.0.1:54321

### Bootstrap the first admin

Sign up normally in the app, then run this in the Supabase SQL editor (or locally with `supabase db` access):

```sql
update public.profiles
set role = 'admin'
where email = 'you@example.com';
```

From then on, admins manage roles from the admin console / service role.

### Running the web app

```bash
cp apps/web/.env.example apps/web/.env.local   # fill in the Supabase URL + anon key (+ service role for staff invites)
pnpm --filter web dev
```

Open http://localhost:3000 and sign in. The app routes by role:

- **client** -> `/chats` (support chat, friends, direct messages, people search, profile)
- **admin / manager / staff** -> `/inbox` (support conversations + the admin console)

Clients who prefer not to install the mobile app can do everything from the website,
including creating their own account at `/signup`.

### Running the mobile app

```bash
cp apps/mobile/.env.example apps/mobile/.env   # fill in the Supabase URL + anon key
pnpm --filter mobile start
```

Push notifications need an EAS project id (`eas init`); without it the app runs and skips push registration.

### Email / SMTP

Until SMTP is configured, keep **Confirm email** disabled in Supabase Auth settings so registration is direct.
The admin console has an Email Settings page (planned) that stores SMTP credentials in Supabase Vault and lets
the admin send a test email. Recommended provider when you get there: Resend or Brevo.

## Deploying

Full runbook: [`docs/deployment.md`](docs/deployment.md).

- **Supabase Cloud** hosts the database, auth, realtime, storage and Edge Functions.
- **Vercel** hosts the web app (client messenger + staff console).
- **Expo EAS** builds the mobile binaries (iOS builds from Windows must use EAS cloud builds).
- **Oracle 1 GB server** is not in the critical path. Use it for nightly `pg_dump` backups
  (`scripts/backup-supabase.sh`) or a tiny worker only.

## Status

- [x] Repository scaffold
- [x] Database schema, RLS policies, helper functions and triggers
- [x] Expo mobile app foundation (auth, client chat, staff inbox, conversation screen, profile, push registration)
- [x] Client messenger (people search, friend requests, direct messages, avatar upload, password change)
- [x] Client web messenger (same flows in the browser, no app install required)
- [x] Staff web inbox (realtime conversation list, claim, reply, close)
- [x] Next.js admin console (users/teams, broadcasts, SMTP settings, audit log)
- [x] Push notification Edge Function
- [x] Broadcast Edge Function
- [x] RLS test suite (`npx supabase test db`)
- [x] End-to-end test suite (`pnpm test:e2e`)
- [x] Deployment runbook (`docs/deployment.md`), EAS config and Oracle backup script
- [ ] Store builds and submission (needs Expo/Apple/Google accounts)
