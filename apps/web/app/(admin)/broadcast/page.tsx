import type { BroadcastRow } from '@cs/shared';
import {
  Card,
  ErrorBanner,
  PageHeader,
  SuccessBanner,
} from '@/components/ui';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { sendBroadcast } from './actions';

export const instant = false;

type BroadcastWithSender = BroadcastRow & {
  sender: { full_name: string | null } | null;
};

export default async function BroadcastPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  const profile = await requireProfile();
  const { error, success } = await searchParams;
  const supabase = await createClient();

  const { data } = await supabase
    .from('broadcasts')
    .select('*, sender:profiles!broadcasts_sender_id_fkey(full_name)')
    .order('created_at', { ascending: false })
    .limit(25);

  const broadcasts = (data ?? []) as BroadcastWithSender[];
  const scope = profile.role === 'admin' ? 'all clients' : "your team's clients";

  return (
    <div>
      <PageHeader
        title="Broadcast"
        subtitle={`Send a push announcement to ${scope}.`}
      />

      <div className="mb-4 space-y-3">
        <ErrorBanner message={error} />
        <SuccessBanner message={success} />
      </div>

      <Card className="mb-6">
        <form action={sendBroadcast} className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            Title
            <input
              name="title"
              required
              maxLength={200}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="Scheduled maintenance tonight"
            />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Message
            <textarea
              name="body"
              required
              maxLength={2000}
              rows={4}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="We will be back at 02:00..."
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Send broadcast
          </button>
        </form>
      </Card>

      <h2 className="mb-3 text-lg font-semibold text-gray-900">Recent broadcasts</h2>
      <div className="space-y-3">
        {broadcasts.length === 0 ? (
          <p className="text-sm text-gray-500">No broadcasts yet.</p>
        ) : null}
        {broadcasts.map((broadcast) => (
          <Card key={broadcast.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-gray-900">{broadcast.title}</p>
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium capitalize">
                  {broadcast.audience === 'all_clients' ? 'all clients' : 'team'}
                </span>
                <span>{broadcast.sender?.full_name ?? 'Unknown'}</span>
                <span>{new Date(broadcast.created_at).toLocaleString()}</span>
              </div>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{broadcast.body}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
