import type { FriendRequestRow, PersonRow } from '@cs/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '@/components/avatar';
import { colors, EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';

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

export default function PeopleScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonRow[] | null>(null);
  const [suggested, setSuggested] = useState<PersonRow[]>([]);
  const [requests, setRequests] = useState<FriendRequestRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [requestList, suggestionList] = await Promise.all([
      supabase.rpc('list_friend_requests'),
      supabase.rpc('suggested_people', { p_limit: 30 }),
    ]);

    if (requestList.error) setError(requestList.error.message);
    else setRequests((requestList.data ?? []) as FriendRequestRow[]);

    if (suggestionList.error) setError(suggestionList.error.message);
    else setSuggested((suggestionList.data ?? []) as PersonRow[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Live refresh when someone sends/accepts a request.
  useEffect(() => {
    const channel = supabase
      .channel('people-requests')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Debounced search: name, username, exact email or phone digits.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      const { data, error: searchError } = await supabase.rpc('search_people', { p_query: q });
      setSearching(false);
      if (searchError) setError(searchError.message);
      else {
        setError(null);
        setResults((data ?? []) as PersonRow[]);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openThread = useCallback(
    (threadId: string | null | undefined) => {
      if (!threadId) return;
      router.push({ pathname: '/dm/[id]', params: { id: threadId } });
    },
    [router],
  );

  const messageFriend = async (person: PersonRow) => {
    setBusy(`person:${person.user_id}`);
    const { data, error: rpcError } = await supabase.rpc('get_or_create_dm_thread', {
      p_other: person.user_id,
    });
    setBusy(null);
    if (rpcError) setError(rpcError.message);
    else openThread(data as string);
  };

  const addFriend = async (person: PersonRow) => {
    setBusy(`person:${person.user_id}`);
    const { error: rpcError } = await supabase.rpc('send_friend_request', {
      p_target: person.user_id,
    });
    setBusy(null);
    if (rpcError) setError(rpcError.message);
    else {
      setError(null);
      await load();
      if (results) {
        const { data } = await supabase.rpc('search_people', { p_query: query.trim() });
        setResults((data ?? []) as PersonRow[]);
      }
    }
  };

  const cancelRequest = async (requestId: string) => {
    setBusy(`request:${requestId}`);
    const { error: deleteError } = await supabase
      .from('friend_requests')
      .delete()
      .eq('id', requestId);
    setBusy(null);
    if (deleteError) setError(deleteError.message);
    else {
      setError(null);
      await load();
      if (results) {
        const { data } = await supabase.rpc('search_people', { p_query: query.trim() });
        setResults((data ?? []) as PersonRow[]);
      }
    }
  };

  const respond = async (requestId: string, accept: boolean) => {
    setBusy(`request:${requestId}`);
    const { data, error: rpcError } = await supabase.rpc('respond_friend_request', {
      p_request: requestId,
      p_accept: accept,
    });
    setBusy(null);
    if (rpcError) setError(rpcError.message);
    else {
      setError(null);
      await load();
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

  const renderButton = (
    person: PersonRow,
    requestId: string | null,
    onAction: () => void,
  ) => {
    const key = requestId ? `request:${requestId}` : `person:${person.user_id}`;
    const isBusy = busy === key;
    return (
      <Pressable
        onPress={onAction}
        disabled={isBusy}
        style={[
          styles.action,
          person.relation === 'outgoing' && styles.actionMuted,
          person.relation === 'friend' && styles.actionPrimary,
        ]}
      >
        {isBusy ? (
          <ActivityIndicator
            size="small"
            color={person.relation === 'friend' ? '#fff' : colors.primary}
          />
        ) : (
          <Text
            style={[
              styles.actionText,
              person.relation === 'outgoing' && styles.actionTextMuted,
              person.relation === 'friend' && styles.actionTextPrimary,
            ]}
          >
            {relationLabel(person.relation)}
          </Text>
        )}
      </Pressable>
    );
  };

  const personRow = (person: PersonRow) => {
    const requestId = person.request_id;
    const onAction = () => {
      if (person.relation === 'friend') messageFriend(person);
      else if (person.relation === 'outgoing' && requestId) cancelRequest(requestId);
      else if (person.relation === 'incoming' && requestId) respond(requestId, true);
      else addFriend(person);
    };

    return (
      <View key={person.user_id} style={styles.row}>
        <Avatar url={person.avatar_url} name={person.full_name ?? person.username} />
        <View style={styles.rowText}>
          <View style={styles.nameRow}>
            <Text style={styles.rowName} numberOfLines={1}>
              {person.full_name ?? person.username ?? 'Client'}
            </Text>
            {person.is_new ? (
              <View style={styles.newBadge}>
                <Text style={styles.newBadgeText}>NEW</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {person.username ? `@${person.username}` : person.bio ?? 'No username yet'}
          </Text>
        </View>
        {renderButton(person, requestId, onAction)}
      </View>
    );
  };

  const requestRow = (request: FriendRequestRow) => {
    const key = `request:${request.request_id}`;
    const isBusy = busy === key;
    return (
      <View key={request.request_id} style={styles.row}>
        <Avatar url={request.avatar_url} name={request.full_name ?? request.username} />
        <View style={styles.rowText}>
          <Text style={styles.rowName} numberOfLines={1}>
            {request.full_name ?? request.username ?? 'Client'}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {request.direction === 'incoming'
              ? 'Wants to be your friend'
              : 'Waiting for them to accept'}
          </Text>
        </View>
        {request.direction === 'incoming' ? (
          <View style={styles.requestActions}>
            <Pressable
              onPress={() => respond(request.request_id, true)}
              disabled={isBusy}
              style={[styles.smallAction, styles.smallActionPrimary]}
            >
              <Text style={styles.smallActionPrimaryText}>Accept</Text>
            </Pressable>
            <Pressable
              onPress={() => respond(request.request_id, false)}
              disabled={isBusy}
              style={styles.smallAction}
            >
              <Text style={styles.smallActionText}>Decline</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => cancelRequest(request.request_id)}
            disabled={isBusy}
            style={[styles.action, styles.actionMuted]}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Text style={[styles.actionText, styles.actionTextMuted]}>Cancel</Text>
            )}
          </Pressable>
        )}
      </View>
    );
  };

  const showSearch = query.trim().length >= 2;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>People</Text>
        <Text style={styles.subtitle}>Find clients by name, @username, email or phone</Text>
      </View>

      <View style={styles.searchWrap}>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Search people..."
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} style={styles.clear}>
            <Text style={styles.clearText}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {showSearch ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Search results</Text>
              {searching ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
            {results && results.length === 0 && !searching ? (
              <EmptyState
                title="No one found"
                message="Try another name, username, exact email or phone number."
              />
            ) : (
              (results ?? []).map(personRow)
            )}
          </>
        ) : (
          <>
            {incoming.length > 0 ? (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Friend requests</Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{incoming.length}</Text>
                  </View>
                </View>
                {incoming.map(requestRow)}
              </>
            ) : null}

            {outgoing.length > 0 ? (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Sent requests</Text>
                </View>
                {outgoing.map(requestRow)}
              </>
            ) : null}

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>New & suggested people</Text>
            </View>
            {suggested.length === 0 ? (
              <EmptyState
                title="You are all caught up"
                message="New clients will appear here when they sign up."
              />
            ) : (
              suggested.map(personRow)
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    backgroundColor: colors.surface,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  search: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  clear: {
    marginLeft: -28,
    padding: 6,
  },
  clearText: {
    color: colors.muted,
    fontSize: 14,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  body: {
    padding: 14,
    gap: 8,
    paddingBottom: 40,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    paddingBottom: 2,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  countBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },
  rowMeta: {
    fontSize: 13,
    color: colors.muted,
  },
  newBadge: {
    backgroundColor: '#DCFCE7',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  newBadgeText: {
    color: colors.success,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  action: {
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  actionPrimary: {
    backgroundColor: colors.primary,
  },
  actionMuted: {
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  actionText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  actionTextPrimary: {
    color: '#fff',
  },
  actionTextMuted: {
    color: colors.muted,
  },
  requestActions: {
    flexDirection: 'row',
    gap: 6,
  },
  smallAction: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallActionPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  smallActionText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  smallActionPrimaryText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
});
