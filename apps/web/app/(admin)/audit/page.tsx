import type { AuditLogRow } from '@cs/shared';
import { Card, PageHeader, Td, Th } from '@/components/ui';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const instant = false;

type AuditWithActor = AuditLogRow & {
  actor: { full_name: string | null; email: string | null } | null;
};

export default async function AuditPage() {
  const profile = await requireProfile();

  if (profile.role !== 'admin') {
    return (
      <div>
        <PageHeader title="Audit log" />
        <Card>
          <p className="text-sm text-gray-600">Only admins can view the audit log.</p>
        </Card>
      </div>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from('audit_logs')
    .select('*, actor:profiles!audit_logs_actor_id_fkey(full_name, email)')
    .order('created_at', { ascending: false })
    .limit(200);

  const logs = (data ?? []) as AuditWithActor[];

  return (
    <div>
      <PageHeader
        title="Audit log"
        subtitle="Blocks, role changes and client reassignments, newest first."
      />

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <Th>When</Th>
              <Th>Action</Th>
              <Th>Actor</Th>
              <Th>Target</Th>
              <Th>Details</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {logs.map((log) => (
              <tr key={log.id}>
                <Td>
                  <span className="text-xs text-gray-500">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </Td>
                <Td>
                  <span className="font-medium text-gray-900">{log.action}</span>
                </Td>
                <Td>{log.actor?.full_name ?? log.actor?.email ?? 'System'}</Td>
                <Td>
                  <span className="text-xs text-gray-500">
                    {log.target_type} {log.target_id ? `· ${log.target_id.slice(0, 8)}…` : ''}
                  </span>
                </Td>
                <Td>
                  <code className="text-xs text-gray-500">
                    {JSON.stringify(log.meta).slice(0, 120)}
                  </code>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.length === 0 ? <p className="p-6 text-sm text-gray-500">No entries yet.</p> : null}
      </div>
    </div>
  );
}
