'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { ChatRoom } from '@/components/chat/chat-room';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type ThreadRow = { id: string; user_a: string; user_b: string };

type PublicProfile = {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

export default function DirectMessagePage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const { profile } = useProfile();
  const [other, setOther] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    const supabase = getSupabaseBrowserClient();

    const load = async () => {
      const { data: threadData, error: threadError } = await supabase
        .from('dm_threads')
        .select('id, user_a, user_b')
        .eq('id', id)
        .maybeSingle();
      const thread = threadData as ThreadRow | null;

      if (!active) return;
      if (threadError || !thread) {
        setError(threadError?.message ?? 'This conversation is not available.');
        setLoading(false);
        return;
      }

      const otherId = thread.user_a === profile.id ? thread.user_b : thread.user_a;
      const { data: personData, error: personError } = await supabase
        .from('public_profiles')
        .select('id, full_name, username, avatar_url')
        .eq('id', otherId)
        .maybeSingle();
      const person = personData as PublicProfile | null;

      if (!active) return;
      if (personError || !person) {
        setError(personError?.message ?? 'This person is not available.');
      } else {
        setOther(person);
      }
      setLoading(false);
    };

    void load();

    return () => {
      active = false;
    };
  }, [id, profile.id]);

  const name = other?.full_name ?? other?.username ?? 'Friend';

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-3xl flex-col border-x border-gray-200 bg-white">
      <header className="flex items-center gap-3 border-b border-gray-200 px-4 py-3">
        <Link href="/chats" className="text-sm font-semibold text-blue-600 hover:underline">
          ← Chats
        </Link>
        {other ? (
          <>
            <Avatar url={other.avatar_url} name={name} size={36} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-bold text-gray-900">{name}</h1>
              <p className="truncate text-xs text-gray-500">
                {other.username ? `@${other.username}` : 'Direct message'}
              </p>
            </div>
          </>
        ) : (
          <h1 className="font-bold text-gray-900">Direct message</h1>
        )}
      </header>

      {loading ? (
        <p className="flex-1 py-10 text-center text-sm text-gray-500">Loading chat…</p>
      ) : error || !other || !id ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
            <p className="font-semibold text-gray-900">Chat unavailable</p>
            <p className="mt-1 text-sm text-gray-500">
              {error ?? 'This conversation is not available.'}
            </p>
            <Link
              href="/chats"
              className="mt-4 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Back to chats
            </Link>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <ChatRoom
            table="dm_messages"
            foreignKey="thread_id"
            id={id}
            currentUserId={profile.id}
            channelKey="dm"
            markRead={() =>
              getSupabaseBrowserClient().rpc('mark_dm_read', { p_thread: id })
            }
            emptyLabel="No messages yet. Say hello!"
          />
        </div>
      )}
    </div>
  );
}
