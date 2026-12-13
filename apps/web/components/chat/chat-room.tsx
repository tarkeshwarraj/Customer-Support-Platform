'use client';

import { useEffect, useRef, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type ChatMessage = {
  id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  type?: string | null;
};

type ChatRoomProps = {
  /** Which table the messages live in. */
  table: 'messages' | 'dm_messages';
  /** Foreign key column on that table. */
  foreignKey: 'conversation_id' | 'thread_id';
  /** Conversation/thread id. */
  id: string;
  currentUserId: string;
  /** Realtime channel name suffix. */
  channelKey: string;
  disabled?: boolean;
  disabledMessage?: string;
  markRead?: () => PromiseLike<unknown>;
  emptyLabel?: string;
  /** Support chats can have several staff senders, so label them. */
  showSenderNames?: boolean;
};

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatRoom({
  table,
  foreignKey,
  id,
  currentUserId,
  channelKey,
  disabled = false,
  disabledMessage,
  markRead,
  emptyLabel = 'No messages yet. Say hello!',
  showSenderNames = false,
}: ChatRoomProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const markReadRef = useRef(markRead);

  // Keep the latest callback without re-subscribing the realtime channel.
  useEffect(() => {
    markReadRef.current = markRead;
  });

  // Load history + subscribe to new messages.
  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();

    const load = async () => {
      const { data, error: loadError } = await supabase
        .from(table)
        .select('*')
        .eq(foreignKey, id)
        .order('created_at', { ascending: false })
        .limit(200);

      if (!active) return;
      if (loadError) {
        setError(loadError.message);
      } else {
        setMessages(((data ?? []) as ChatMessage[]).slice().reverse());
        setError(null);
      }
      setLoading(false);
      await markReadRef.current?.();
    };

    load();

    const channel = supabase
      .channel(`${channelKey}:${id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table,
          filter: `${foreignKey}=eq.${id}`,
        },
        (payload: { new: ChatMessage }) => {
          const incoming = payload.new;
          setMessages((current) =>
            current.some((message) => message.id === incoming.id)
              ? current
              : [...current, incoming],
          );
          void markReadRef.current?.();
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [table, foreignKey, id, channelKey]);

  // Sender display names for support chats (clients can see their team).
  useEffect(() => {
    if (!showSenderNames || messages.length === 0) return;

    const ids = Array.from(
      new Set(messages.map((message) => message.sender_id).filter((sid) => sid !== currentUserId)),
    );
    if (ids.length === 0) return;

    let active = true;
    const supabase = getSupabaseBrowserClient();
    supabase
      .from('profiles')
      .select('id, full_name, username')
      .in('id', ids)
      .then(
        (result: {
          data: { id: string; full_name: string | null; username: string | null }[] | null;
        }) => {
          if (!active || !result.data) return;
          setSenderNames(
            Object.fromEntries(
              result.data.map((person) => [
                person.id,
                person.full_name ?? (person.username ? `@${person.username}` : 'Team'),
              ]),
            ),
          );
        },
      );

    return () => {
      active = false;
    };
  }, [messages, currentUserId, showSenderNames]);

  // Keep the newest message in view.
  useEffect(() => {
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages.length, loading]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending || disabled) return;

    setSending(true);
    setError(null);
    setDraft('');

    const supabase = getSupabaseBrowserClient();
    const { data, error: sendError } = await supabase
      .from(table)
      .insert({ [foreignKey]: id, sender_id: currentUserId, body })
      .select('*')
      .single();

    if (sendError) {
      setError(sendError.message);
      setDraft(body);
    } else if (data) {
      const saved = data as ChatMessage;
      setMessages((current) =>
        current.some((message) => message.id === saved.id) ? current : [...current, saved],
      );
    }
    setSending(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-5">
        {loading ? (
          <p className="py-8 text-center text-sm text-gray-500">Loading messages…</p>
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">{emptyLabel}</p>
        ) : (
          messages.map((message) => {
            if (message.type === 'system') {
              return (
                <p key={message.id} className="py-1 text-center text-xs text-gray-500">
                  {message.body}
                </p>
              );
            }

            const mine = message.sender_id === currentUserId;
            return (
              <div
                key={message.id}
                className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
              >
                {!mine && showSenderNames ? (
                  <span className="mb-0.5 px-1 text-[11px] font-medium text-gray-500">
                    {senderNames[message.sender_id] ?? 'Team'}
                  </span>
                ) : null}
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm sm:max-w-[70%] ${
                    mine
                      ? 'rounded-br-md bg-blue-600 text-white'
                      : 'rounded-bl-md border border-gray-200 bg-gray-100 text-gray-900'
                  }`}
                >
                  <span className="block whitespace-pre-wrap break-words">{message.body}</span>
                  <span
                    className={`mt-1 block text-right text-[10px] ${
                      mine ? 'text-blue-100' : 'text-gray-500'
                    }`}
                  >
                    {formatTime(message.created_at)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {error ? (
        <p className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>
      ) : null}

      {disabled ? (
        <p className="border-t border-gray-200 bg-gray-50 px-4 py-4 text-center text-sm text-gray-500">
          {disabledMessage ?? 'You cannot send messages right now.'}
        </p>
      ) : (
        <div className="flex items-end gap-2 border-t border-gray-200 bg-white px-3 py-3 sm:px-4">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Type a message…  (Enter to send, Shift+Enter for a new line)"
            className="max-h-32 min-h-[42px] flex-1 resize-y rounded-2xl border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || !draft.trim()}
            className="rounded-2xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      )}
    </div>
  );
}
