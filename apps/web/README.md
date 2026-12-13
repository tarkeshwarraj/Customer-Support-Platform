# Web app (Next.js)

The website serves every account type from one domain:

| Route | Who | What |
|---|---|---|
| `/signup`, `/login` | everyone | Sign in, or self-register as a client |
| `/chats`, `/chat`, `/dm/[id]` | clients | Support chat and client-to-client direct messages (realtime) |
| `/people` | clients | Search by name / `@username` / exact email / phone, friend requests, suggestions |
| `/profile` | clients | Edit profile, upload avatar, change password, sign out |
| `/inbox`, `/conversation/[id]` | admin / manager / staff | Support inbox: see, claim, reply to and close conversations |
| `/dashboard`, `/users`, `/broadcast`, `/settings`, `/audit` | staff-like | Team management and admin console |

`/` redirects each signed-in account to the right home page; unauthenticated
visitors go to `/login`.

## Development

```bash
cp .env.example .env.local   # Supabase URL + anon key (+ service role for staff invites)
pnpm install
pnpm --filter web dev
```

Open http://localhost:3000.

Environment variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only, used when admins/managers create staff accounts)

## How chat works

- Server components check the session (`@supabase/ssr` cookies) and protect each
  route group.
- Chat screens are client components using a browser Supabase client that shares
  the same cookies. Writes and realtime subscriptions therefore run as the
  signed-in user, and Postgres RLS remains the security boundary.
- Sending a message from the web queues the same push notification as the mobile
  app for the recipient.

```bash
pnpm --filter web build   # production build
pnpm --filter web lint    # eslint
```
