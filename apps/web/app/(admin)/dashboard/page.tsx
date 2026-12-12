import { Card, PageHeader } from '@/components/ui';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const instant = false;

export default async function DashboardPage() {
  const profile = await requireProfile();
  const supabase = await createClient();

  const [
    { count: clients },
    { count: staff },
    { count: openConversations },
    { count: unassigned },
  ] = await Promise.all([
    supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'client'),
    supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'staff'),
    supabase.from('conversations').select('*', { count: 'exact', head: true }).neq('status', 'closed'),
    supabase
      .from('conversations')
      .select('*', { count: 'exact', head: true })
      .is('assigned_staff_id', null)
      .neq('status', 'closed'),
  ]);

  const stats = [
    { label: 'Clients', value: clients ?? 0 },
    { label: 'Staff', value: staff ?? 0 },
    { label: 'Open conversations', value: openConversations ?? 0 },
    { label: 'Unassigned', value: unassigned ?? 0 },
  ];

  return (
    <div>
      <PageHeader
        title={`Welcome, ${profile.full_name ?? 'team'}`}
        subtitle="Overview of your support workspace."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <p className="text-sm text-gray-500">{stat.label}</p>
            <p className="mt-2 text-3xl font-bold text-gray-900">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <h2 className="text-lg font-semibold text-gray-900">Quick start</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-gray-600">
          <li>
            Create manager and staff accounts in <strong>Users &amp; teams</strong>. Staff are
            tied to a manager, and clients are auto-assigned to the least-loaded manager.
          </li>
          <li>
            Clients register from the mobile app and chat with their team - every staff member
            of that team gets a push notification and can claim the chat.
          </li>
          <li>
            Send announcements from <strong>Broadcast</strong> and configure email in{' '}
            <strong>Settings</strong>.
          </li>
        </ol>
      </Card>
    </div>
  );
}
