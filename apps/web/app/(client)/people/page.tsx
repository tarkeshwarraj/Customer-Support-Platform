'use client';

import type { FriendRequestRow, PersonRow } from '@cs/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

function relationLabel(relation: PersonRow['relation']): string {
  switch (relation) {
    case 'friend':
      return 'Message';
    case 'outgoing':
      return 'Cancel';
    case 'incoming':
      return 'Accept';
    default:
      return 'Add';
  }
}

export default function PeoplePage() {
  const router = useRouter();
  const { profile } = useProfile();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonRow[] | null>(null);
  const [suggested, setSuggested] = useState<PersonRow[]>([]);
  const [requests, setRequests] = useState<FriendRequestRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const [requestList, suggestionList] = await Promise.all([
      supabase.rpc('list_friend_requests'),
      supabase.rpc('suggested_people', { p_limit: 30 }),
    ]);

    if (requestList.error) setError(requestList.error.message);
    else setRequests((requestList.data ?? []) as FriendRequestRow[]);

    if (suggestionList.error) setError(suggestionList.error.message);
    else setSuggested((suggestionList.data ?? []) as PersonRow[]);

    setLoading(false);
  }, []);

  useEffect(() => {
    // Async fetch; React's lint rule cannot see across the promise boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Live refresh when someone sends/accepts a request.
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    const channel = supabase
      .channel(`web-people-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => void load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load, profile.id]);

  // Debounced search: name, username, exact email or phone digits.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;

    let active = true;
    const timer = setTimeout(async () => {
      if (!active) return;
      setSearching(true);
      const supabase = getSupabaseBrowserClient();
      const { data, error: searchError } = await supabase.rpc('search_people', { p_query: q });
      if (!active) return;
      setSearching(false);
      if (searchError) {
        setError(searchError.message);
      } else {
        setError(null);
        setResults((data ?? []) as PersonRow[]);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const refreshResults = useCallback(async () => {
    const q = query.trim();
    if (q.length < 2) return;
    const supabase = getSupabaseBrowserClient();
    const { data } = await supabase.rpc('search_people', { p_query: q });
    setResults((data ?? []) as PersonRow[]);
  }, [query]);

  const openThread = useCallback(
    (threadId: string | null | undefined) => {
      if (threadId) router.push(`/dm/${threadId}`);
    },
    [router],
  );

  const messageFriend = async (person: PersonRow) => {
    setBusy(`person:${person.user_id}`);
    const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
      'get_or_create_dm_thread',
      { p_other: person.user_id },
    );
    setBusy(null);
    if (rpcError) setError(rpcError.message);
    else openThread(data as string);
  };

  const addFriend = async (person: PersonRow) => {
    setBusy(`person:${person.user_id}`);
    const { error: rpcError } = await getSupabaseBrowserClient().rpc('send_friend_request', {
      p_target: person.user_id,
    });
    setBusy(null);
    if (rpcError) {
      setError(rpcError.message);
    } else {
      setError(null);
      await load();
      await refreshResults();
    }
  };

  const cancelRequest = async (requestId: string) => {
    setBusy(`request:${requestId}`);
    const { error: deleteError } = await getSupabaseBrowserClient()
      .from('friend_requests')
      .delete()
      .eq('id', requestId);
    setBusy(null);
    if (deleteError) {
      setError(deleteError.message);
    } else {
      setError(null);
      await load();
      await refreshResults();
    }
  };

  const respond = async (requestId: string, accept: boolean) => {
    setBusy(`request:${requestId}`);
    const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
      'respond_friend_request',
      { p_request: requestId, p_accept: accept },
    );
    setBusy(null);
    if (rpcError) {
      setError(rpcError.message);
    } else {
      setError(null);
      await load();
      await refreshResults();
      if (accept) openThread(data as string | null);
    }
  };

  const incoming = useMemo(
    () => requests.filter((request) => request.direction === 'incoming'),
    [requests],
  );
  const outgoing = useMemo(
    () => requests.filter((request) => request.direction === 'outgoing'),
    [requests],
  );

  const personRow = (person: PersonRow) => {
    const requestId = person.request_id;
    const key = requestId ? `request:${requestId}` : `person:${person.user_id}`;
    const isBusy = busy === key;
    const onAction = () => {
      if (person.relation === 'friend') void messageFriend(person);
      else if (person.relation === 'outgoing' && requestId) void cancelRequest(requestId);
      else if (person.relation === 'incoming' && requestId) void respond(requestId, true);
      else void addFriend(person);
    };

    const primary = person.relation === 'friend' || person.relation === 'incoming';
    const muted = person.relation === 'outgoing';

    return (
      <li
        key={person.user_id}
        className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3"
      >
        <Avatar url={person.avatar_url} name={person.full_name ?? person.username} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-semibold text-gray-900">
              {person.full_name ?? person.username ?? 'Client'}
            </p>
            {person.is_new ? (
              <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-green-700">
                NEW
              </span>
            ) : null}
          </div>
          <p className="truncate text-sm text-gray-500">
            {person.username ? `@${person.username}` : person.bio ?? 'No username yet'}
          </p>
        </div>
        <button
          type="button"
          onClick={onAction}
          disabled={isBusy}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
            primary
              ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
              : muted
                ? 'border-gray-300 bg-white text-gray-500 hover:bg-gray-50'
                : 'border-blue-600 bg-white text-blue-600 hover:bg-blue-50'
          }`}
        >
          {isBusy ? '…' : relationLabel(person.relation)}
        </button>
      </li>
    );
  };

  const requestRow = (request: FriendRequestRow) => {
    const key = `request:${request.request_id}`;
    const isBusy = busy === key;

    return (
      <li
        key={request.request_id}
        className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3"
      >
        <Avatar url={request.avatar_url} name={request.full_name ?? request.username} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-gray-900">
            {request.full_name ?? request.username ?? 'Client'}
          </p>
          <p className="truncate text-sm text-gray-500">
            {request.direction === 'incoming'
              ? 'Wants to be your friend'
              : 'Waiting for them to accept'}
          </p>
        </div>
        {request.direction === 'incoming' ? (
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              onClick={() => void respond(request.request_id, true)}
              disabled={isBusy}
              className="rounded-full bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => void respond(request.request_id, false)}
              disabled={isBusy}
              className="rounded-full border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void cancelRequest(request.request_id)}
            disabled={isBusy}
            className="shrink-0 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-500 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancel
          </button>
        )}
      </li>
    );
  };

  const showSearch = query.trim().length >= 2;

  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-gray-900">People</h1>
      <p className="mt-1 text-sm text-gray-500">
        Find clients by name, @username, exact email or phone number.
      </p>

      <div className="relative mt-4">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search people..."
          autoCapitalize="none"
          autoCorrect="off"
          className="w-full rounded-full border border-gray-300 bg-white px-4 py-2.5 pr-10 text-sm focus:border-blue-500 focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-sm text-gray-500 hover:bg-gray-100"
            aria-label="Clear search"
          >
            ✕
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {showSearch ? (
        <section className="mt-5">
          <div className="mb-2 flex items-center gap-2 px-1">
            <h2 className="text-xs font-bold uppercase tracking-wide text-gray-500">
              Search results
            </h2>
            {searching ? <span className="text-xs text-gray-500">Searching…</span> : null}
          </div>
          {results && results.length === 0 && !searching ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
              <p className="font-semibold text-gray-900">No one found</p>
              <p className="mt-1 text-sm text-gray-500">
                Try another name, username, exact email or phone number.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">{(results ?? []).map(personRow)}</ul>
          )}
        </section>
      ) : loading ? (
        <p className="py-10 text-center text-sm text-gray-500">Loading people…</p>
      ) : (
        <>
          {incoming.length > 0 ? (
            <section className="mt-5">
              <div className="mb-2 flex items-center gap-2 px-1">
                <h2 className="text-xs font-bold uppercase tracking-wide text-gray-500">
                  Friend requests
                </h2>
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {incoming.length}
                </span>
              </div>
              <ul className="space-y-2">{incoming.map(requestRow)}</ul>
            </section>
          ) : null}

          {outgoing.length > 0 ? (
            <section className="mt-5">
              <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-gray-500">
                Sent requests
              </h2>
              <ul className="space-y-2">{outgoing.map(requestRow)}</ul>
            </section>
          ) : null}

          <section className="mt-5">
            <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wide text-gray-500">
              New &amp; suggested people
            </h2>
            {suggested.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
                <p className="font-semibold text-gray-900">You are all caught up</p>
                <p className="mt-1 text-sm text-gray-500">
                  New clients will appear here when they sign up.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">{suggested.map(personRow)}</ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
