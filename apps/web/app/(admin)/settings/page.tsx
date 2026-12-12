import { Card, ErrorBanner, PageHeader, SuccessBanner } from '@/components/ui';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { saveSmtpSettings } from './actions';

export const instant = false;

type SmtpSettings = {
  host?: string;
  port?: number;
  username?: string;
  from_email?: string;
  secure?: boolean;
  password?: string;
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const profile = await requireProfile();
  const { error, success } = await searchParams;

  if (profile.role !== 'admin') {
    return (
      <div>
        <PageHeader title="Settings" />
        <Card>
          <p className="text-sm text-gray-600">
            Only admins can view or change system settings.
          </p>
        </Card>
      </div>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from('settings')
    .select('value')
    .eq('key', 'smtp')
    .maybeSingle();

  const smtp = (data?.value ?? {}) as SmtpSettings;

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Email (SMTP) configuration used by the platform."
      />

      <div className="mb-4 space-y-3">
        <ErrorBanner message={error} />
        <SuccessBanner message={success} />
      </div>

      <Card className="max-w-2xl">
        <form action={saveSmtpSettings} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-gray-700">
              SMTP host
              <input
                name="host"
                defaultValue={smtp.host ?? ''}
                placeholder="smtp.resend.com"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Port
              <input
                name="port"
                type="number"
                defaultValue={smtp.port ?? 587}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Username
              <input
                name="username"
                defaultValue={smtp.username ?? ''}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Password
              <input
                name="password"
                type="password"
                placeholder={smtp.password ? 'Leave blank to keep current' : ''}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-gray-700 sm:col-span-2">
              From email
              <input
                name="from_email"
                type="email"
                defaultValue={smtp.from_email ?? ''}
                placeholder="support@example.com"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input name="secure" type="checkbox" defaultChecked={smtp.secure ?? true} />
            Use TLS (port 465)
          </label>

          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Save settings
          </button>
        </form>

        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Note: the password is stored in the admin-only settings table for now. Before
          production it should move to Supabase Vault, and a <code>send-email</code> Edge
          Function will use it to send the test email.
        </p>
      </Card>
    </div>
  );
}
