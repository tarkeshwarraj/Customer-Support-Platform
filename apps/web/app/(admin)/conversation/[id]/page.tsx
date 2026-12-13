'use client';

import type { ConversationRow } from '@cs/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChatRoom } from '@/components/chat/chat-room';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type ConversationWithClient = ConversationRow & {
  client: { id: string; full_name: string | null; blocked_at: string | null } | null;
};

export default function StaffConversationPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const { profile } = useProfile();
  const [conversation, setConversation] = useState<ConversationWithClient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const supabase = getSupabaseBrowserClient();
    const { data, error: loadError } = await supabase
      .from('conversations')
      .select('*, client:profiles!conversations_client_id_fkey(id, full_name, blocked_at)')
      .eq('id', id)
      .maybeSingle();
    const row = data as ConversationWithClient | null;

    if (loadError) setError(loadError.message);
    else if (!row) setError('This conversation is not available.');
    else {
      setConversation(row);
      setError(null);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    // Async fetch; React's lint rule cannot see across the promise boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Keep the header in sync when someone else claims or closes it.
  useEffect(() => {
    if (!id) return;
    const supabase = getSupabaseBrowserClient();
    const channel = supabase
      .channel(`web-conversation-${id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations',
          filter: `id=eq.${id}`,
        },
        () => void load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, load]);

  const claim = async () => {
    if (!id) return;
    setClaiming(true);
    const { error: claimError } = await getSupabaseBrowserClient().rpc('claim_conversation', {
      p_conversation: id,
    });
    if (claimError) setError(claimError.message);
    await load();
    setClaiming(false);
  };

  const close = async () => {
    if (!id) return;
    const { error: closeError } = await getSupabaseBrowserClient().rpc('close_conversation', {
      p_conversation: id,
    });
    if (closeError) setError(closeError.message);
    await load();
  };

  if (!id) return null;

  if (loading) {
    return <p className="py-10 text-center text-sm text-gray-500">Loading conversation…</p>;
  }

  if (!conversation) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
        <p className="font-semibold text-gray-900">Conversation unavailable</p>
        <p className="mt-1 text-sm text-gray-500">
          {error ?? 'This conversation is not available.'}
        </p>
        <Link
          href="/inbox"
          className="mt-4 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Back to inbox
        </Link>
      </div>
    );
  }

  const claimedByOther =
    Boolean(conversation.assigned_staff_id) && conversation.assigned_staff_id !== profile.id;
  const canClaim = !conversation.assigned_staff_id && conversation.status !== 'closed';
  const closed = conversation.status === 'closed';
  const clientName = conversation.client?.full_name ?? 'Client';

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white lg:h-[calc(100dvh-4rem)]">
      <header className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-4 py-3">
        <Link href="/inbox" className="text-sm font-semibold text-blue-600 hover:underline">
          ← Inbox
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-bold text-gray-900">{clientName}</h1>
          <p className="truncate text-xs capitalize text-gray-500">
            {conversation.status}
            {conversation.assigned_staff_id
              ? conversation.assigned_staff_id === profile.id
                ? ' · you are handling this'
                : ' · handled by another staff member'
              : ' · unassigned'}
          </p>
        </div>

        {canClaim ? (
          <button
            type="button"
            onClick={() => void claim()}
            disabled={claiming}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {claiming ? 'Claiming…' : 'Claim'}
          </button>
        ) : null}

        {!closed && !claimedByOther ? (
          <button
            type="button"
            onClick={() => void close()}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-600 hover:bg-gray-50"
          >
            Close
          </button>
        ) : null}
      </header>

      {conversation.client?.blocked_at ? (
        <p className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700">
          This client is blocked. They cannot send new messages.
        </p>
      ) : null}

      {error ? (
        <p className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>
      ) : null}

      <div className="min-h-0 flex-1">
        <ChatRoom
          table="messages"
          foreignKey="conversation_id"
          id={conversation.id}
          currentUserId={profile.id}
          channelKey="staff-conversation"
          showSenderNames
          markRead={() =>
            getSupabaseBrowserClient().rpc('mark_conversation_read', {
              p_conversation: conversation.id,
            })
          }
          disabled={closed || claimedByOther}
          disabledMessage={
            closed
              ? 'This conversation is closed.'
              : 'Another staff member is handling this conversation.'
          }
          emptyLabel="No messages yet."
        />
      </div>
    </div>
  );
}
