'use client';

import type { ConversationRow } from '@cs/shared';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type ConversationWithClient = ConversationRow & {
  client: { id: string; full_name: string | null; blocked_at: string | null } | null;
};

type Filter = 'all' | 'unassigned' | 'mine';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'mine', label: 'Mine' },
];

function formatWhen(value: string): string {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

export default function InboxPage() {
  const { profile } = useProfile();
  const [conversations, setConversations] = useState<ConversationWithClient[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const { data, error: loadError } = await supabase
      .from('conversations')
      .select('*, client:profiles!conversations_client_id_fkey(id, full_name, blocked_at)')
      .order('last_message_at', { ascending: false })
      .limit(200);

    if (loadError) setError(loadError.message);
    else {
      setConversations((data ?? []) as ConversationWithClient[]);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // Async fetch; React's lint rule cannot see across the promise boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    const channel = supabase
      .channel('web-staff-inbox')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        () => void load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const visible = useMemo(() => {
    if (filter === 'unassigned') return conversations.filter((row) => !row.assigned_staff_id);
    if (filter === 'mine') return conversations.filter((row) => row.assigned_staff_id === profile.id);
    return conversations;
  }, [conversations, filter, profile.id]);

  const unassignedCount = conversations.filter((row) => !row.assigned_staff_id).length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inbox</h1>
          <p className="mt-1 text-sm text-gray-500">
            {conversations.length} conversation{conversations.length === 1 ? '' : 's'} ·{' '}
            {unassignedCount} waiting to be claimed
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              className={`rounded-full px-3 py-1 text-sm font-medium ${
                filter === item.value
                  ? 'bg-blue-600 text-white'
                  : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="py-10 text-center text-sm text-gray-500">Loading conversations…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
          <p className="font-semibold text-gray-900">No conversations here</p>
          <p className="mt-1 text-sm text-gray-500">
            Client messages will appear here in real time.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.map((conversation) => (
            <li key={conversation.id}>
              <Link
                href={`/conversation/${conversation.id}`}
                className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 transition hover:bg-gray-50"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gray-100 font-semibold text-gray-600">
                  {(conversation.client?.full_name ?? 'C').charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-gray-900">
                      {conversation.client?.full_name ?? 'Client'}
                    </span>
                    <span className="shrink-0 text-xs text-gray-500">
                      {formatWhen(conversation.last_message_at)}
                    </span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold capitalize ${
                        conversation.status === 'open'
                          ? 'bg-amber-100 text-amber-800'
                          : conversation.status === 'closed'
                            ? 'bg-gray-100 text-gray-700'
                            : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {conversation.status}
                    </span>
                    <span className="text-gray-500">
                      {conversation.assigned_staff_id
                        ? conversation.assigned_staff_id === profile.id
                          ? 'Assigned to you'
                          : 'Assigned to a teammate'
                        : 'Unassigned'}
                    </span>
                    {conversation.client?.blocked_at ? (
                      <span className="font-semibold text-red-600">Blocked</span>
                    ) : null}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
