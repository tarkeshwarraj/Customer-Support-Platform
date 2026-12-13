# Deployment runbook

Everything here needs your accounts (Supabase, Vercel, Expo, Apple/Google, Oracle).
The repository already contains everything else: migrations, Edge Functions,
`eas.json`, and the backup script.

---

## 1. Supabase Cloud (database, auth, realtime, storage, functions)

1. Create a project at https://supabase.com/dashboard (pick the region closest to
   your users, e.g. Mumbai/Singapore for India).
2. Save the project ref, the database password and the API keys (Project Settings -> API).
3. Link and push the migrations from the repo:

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```

4. Auth settings (Authentication -> Providers / Settings):
   - Email provider enabled.
   - **Confirm email OFF** until SMTP is configured (direct registration).
   - Set the Site URL and redirect URLs to your Vercel domain.
5. Deploy the Edge Functions:

   ```bash
   npx supabase functions deploy push-notifications
   npx supabase functions deploy send-broadcast
   npx supabase secrets set EXPO_ACCESS_TOKEN=<expo access token> CRON_SECRET=<random string>
   ```

6. Bootstrap the first admin: sign up in the app, then run in the SQL editor:

   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```

7. Schedule the push worker (Dashboard -> Database -> Extensions: enable `pg_cron` and `pg_net`, then):

   ```sql
   select cron.schedule(
     'drain-push-queue',
     '* * * * *',
     $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/push-notifications',
       headers := jsonb_build_object(
         'Authorization', 'Bearer <service-role-key>',
         'Content-Type', 'application/json'
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```

   Note: the service role key is stored in the cron job definition. For a hardened
   setup, read it from Vault inside the cron SQL instead.

---

## 2. Vercel (web app: client messenger + staff console)

1. Import the repository in Vercel.
2. Root directory: `apps/web`. Enable "include files outside the root directory"
   (pnpm workspace monorepo).
3. Environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only, used to create staff accounts)
4. Deploy. Add the resulting domain to Supabase Auth redirect URLs.
   Clients can then sign in on the website and use the messenger without the
   mobile app; staff land in the support inbox.

---

## 3. Mobile builds (EAS)

Prereqs: Expo account, Apple Developer account (iOS), Google Play account (Android).

```bash
npm i -g eas-cli      # or: npx eas-cli
cd apps/mobile
eas login
eas init              # adds extra.eas.projectId to app.json (required for push tokens)
```

Push credentials:
- **Android**: create a Firebase project, add the Android app with package
  `com.customersupport.messenger`, download `google-services.json` into
  `apps/mobile/` and add `"googleServicesFile": "./google-services.json"` under
  `expo.android` in `app.json`. Upload the FCM V1 service account key with
  `eas credentials`.
- **iOS**: EAS manages the APNs key through `eas credentials` (needs the Apple
  developer account).

Builds:

```bash
eas build --profile preview --platform android    # installable APK, internal
eas build --profile preview --platform ios        # internal distribution
eas build --profile production --platform all     # store binaries
eas submit --platform android                    # Play Console
eas submit --platform ios                        # App Store Connect
```

App store assets (icon, splash, screenshots, privacy policy) are needed before
submission. Change `ios.bundleIdentifier` / `android.package` in `app.json` if
`com.customersupport.messenger` is not yours.

---

## 4. Oracle 1 GB server (backups only)

The server is deliberately not in the critical path. Best use: nightly logical
backups of the Supabase database.

1. Install the Postgres client:

   ```bash
   sudo apt update && sudo apt install -y postgresql-client
   ```

2. Copy `scripts/backup-supabase.sh` to `/usr/local/bin/supabase-backup` and create
   `/etc/supabase-backup.env` (chmod 600) with the values documented in the script.
3. Add a systemd timer (`/etc/systemd/system/supabase-backup.service`):

   ```ini
   [Unit]
   Description=Supabase nightly backup

   [Service]
   Type=oneshot
   EnvironmentFile=/etc/supabase-backup.env
   ExecStart=/usr/local/bin/supabase-backup
   ```

   and `/etc/systemd/system/supabase-backup.timer`:

   ```ini
   [Unit]
   Description=Run the Supabase backup daily

   [Timer]
   OnCalendar=*-*-* 02:30:00
   Persistent=true

   [Install]
   WantedBy=timers.target
   ```

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now supabase-backup.timer
   ```

4. Always Free block storage is generous (200 GB total), so keep 14+ days of
   backups. Test a restore at least once:

   ```bash
   gunzip -c backup.sql.gz | psql "postgresql://postgres:<password>@<host>:5432/postgres"
   ```

---

## 5. Post-deploy checklist

- [ ] Admin can sign in to the Vercel console.
- [ ] Client can sign up in the mobile app and is assigned to a manager.
- [ ] Client can sign in on the website and open the support chat / DMs.
- [ ] Client message appears in the web staff inbox and a push arrives on a device.
- [ ] Staff can claim and reply; the client receives a push.
- [ ] Broadcast from admin reaches all clients.
- [ ] SMTP configured in Settings (and the password moved to Vault).
- [ ] Nightly backup ran on the Oracle server and a restore was tested.
