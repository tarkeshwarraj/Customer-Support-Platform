'use client';

import type { ConversationRow } from '@cs/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChatRoom } from '@/components/chat/chat-room';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export default function SupportChatPage() {
  const { profile } = useProfile();
  const [conversation, setConversation] = useState<ConversationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();

    supabase
      .rpc('get_or_create_my_conversation')
      .then(
        (result: {
          data: ConversationRow | null;
          error: { message: string } | null;
        }) => {
          if (!active) return;
          if (result.error) setError(result.error.message);
          else setConversation(result.data ?? null);
          setLoading(false);
        },
      );

    return () => {
      active = false;
    };
  }, []);

  const blocked = Boolean(profile.blocked_at);
  const closed = conversation?.status === 'closed';
  const disabled = blocked || closed;

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-3xl flex-col border-x border-gray-200 bg-white">
      <header className="flex items-center gap-3 border-b border-gray-200 px-4 py-3">
        <Link href="/chats" className="text-sm font-semibold text-blue-600 hover:underline">
          ← Chats
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-bold text-gray-900">Support team</h1>
          <p className="truncate text-xs capitalize text-gray-500">
            {conversation
              ? conversation.assigned_staff_id
                ? `${conversation.status} · agent assigned`
                : `${conversation.status} · waiting for an agent`
              : 'Connecting…'}
          </p>
        </div>
      </header>

      {error ? (
        <p className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>
      ) : null}

      {loading || !conversation ? (
        <p className="flex-1 py-10 text-center text-sm text-gray-500">
          {error ? 'Could not open the support chat.' : 'Opening your chat…'}
        </p>
      ) : (
        <div className="min-h-0 flex-1">
          <ChatRoom
            table="messages"
            foreignKey="conversation_id"
            id={conversation.id}
            currentUserId={profile.id}
            channelKey="support-chat"
            showSenderNames
            markRead={() =>
              getSupabaseBrowserClient().rpc('mark_conversation_read', {
                p_conversation: conversation.id,
              })
            }
            disabled={disabled}
            disabledMessage={
              blocked
                ? 'Your account is blocked. Contact support to restore access.'
                : 'This conversation is closed.'
            }
            emptyLabel="No messages yet. Tell us how we can help."
          />
        </div>
      )}
    </div>
  );
}
