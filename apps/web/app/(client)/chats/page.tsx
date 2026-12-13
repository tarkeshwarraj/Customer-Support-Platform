'use client';

import type { ConversationRow, DmThreadRow } from '@cs/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

function formatWhen(value: string): string {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

export default function ChatsPage() {
  const { profile } = useProfile();
  const [support, setSupport] = useState<ConversationRow | null>(null);
  const [threads, setThreads] = useState<DmThreadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const [conversation, list] = await Promise.all([
      supabase.rpc('get_or_create_my_conversation'),
      supabase.rpc('list_dm_threads'),
    ]);

    if (conversation.error) setError(conversation.error.message);
    else setSupport((conversation.data as ConversationRow | null) ?? null);

    if (list.error) setError(list.error.message);
    else setThreads((list.data ?? []) as DmThreadRow[]);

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
      .channel('web-client-chats')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dm_threads' },
        () => void load(),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'dm_messages' },
        () => void load(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `client_id=eq.${profile.id}`,
        },
        () => void load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load, profile.id]);

  const unread = threads.reduce((total, thread) => total + thread.unread_count, 0);

  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Chats</h1>
          <p className="mt-1 text-sm text-gray-500">
            {profile.username ? `@${profile.username}` : profile.full_name ?? 'Messenger'}
            {unread > 0 ? ` · ${unread} unread` : ''}
          </p>
        </div>
        <Link
          href="/people"
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Find people
        </Link>
      </div>

      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <Link
        href="/chat"
        className="mb-4 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 transition hover:bg-blue-100"
      >
        <Avatar name="Support" size={46} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-gray-900">Support team</span>
          <span className="block truncate text-sm text-gray-600">
            {support?.status === 'claimed'
              ? 'An agent is handling your chat'
              : 'Questions? We are here to help'}
          </span>
        </span>
        <span className="text-2xl text-gray-400">›</span>
      </Link>

      <div className="mb-2 flex items-center gap-2 px-1">
        <h2 className="text-xs font-bold uppercase tracking-wide text-gray-500">Friends</h2>
        <span className="text-xs text-gray-500">{threads.length}</span>
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-gray-500">Loading chats…</p>
      ) : threads.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <p className="font-semibold text-gray-900">No chats yet</p>
          <p className="mt-1 text-sm text-gray-500">
            Find other people, send a friend request, and start chatting.
          </p>
          <Link
            href="/people"
            className="mt-4 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Find people
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {threads.map((thread) => (
            <li key={thread.thread_id}>
              <Link
                href={`/dm/${thread.thread_id}`}
                className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 transition hover:bg-gray-50"
              >
                <Avatar
                  url={thread.avatar_url}
                  name={thread.full_name ?? thread.username}
                  size={46}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-gray-900">
                      {thread.full_name ?? thread.username ?? 'Friend'}
                    </span>
                    <span className="shrink-0 text-xs text-gray-500">
                      {formatWhen(thread.last_message_at)}
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-gray-500">
                      {thread.last_message ?? 'Say hello 👋'}
                    </span>
                    {thread.unread_count > 0 ? (
                      <span className="min-w-5 rounded-full bg-blue-600 px-1.5 py-0.5 text-center text-[11px] font-bold text-white">
                        {thread.unread_count}
                      </span>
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
