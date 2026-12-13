import type { ConversationRow, DmThreadRow } from '@cs/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '@/components/avatar';
import { colors, EmptyState, PrimaryButton } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

function formatWhen(value: string): string {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

export default function ChatsScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const [support, setSupport] = useState<ConversationRow | null>(null);
  const [threads, setThreads] = useState<DmThreadRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [conversation, list] = await Promise.all([
      supabase.rpc('get_or_create_my_conversation'),
      supabase.rpc('list_dm_threads'),
    ]);
    if (conversation.data) setSupport(conversation.data as ConversationRow);
    if (list.data) setThreads(list.data as DmThreadRow[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const channel = supabase
      .channel('client-chats')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dm_threads' },
        () => load(),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'dm_messages' },
        () => load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const unread = threads.reduce((total, thread) => total + thread.unread_count, 0);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Chats</Text>
          <Text style={styles.subtitle}>
            {profile?.username ? `@${profile.username}` : profile?.full_name ?? 'Messenger'}
            {unread > 0 ? ` · ${unread} unread` : ''}
          </Text>
        </View>
        <Pressable onPress={() => router.push('/people')} hitSlop={12}>
          <Text style={styles.headerLink}>Find people</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <Pressable style={styles.supportCard} onPress={() => router.push('/chat')}>
          <Avatar name="Support" size={46} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Support team</Text>
            <Text style={styles.rowPreview}>
              {support?.status === 'claimed'
                ? 'An agent is handling your chat'
                : 'Questions? We are here to help'}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Friends</Text>
          <Text style={styles.sectionCount}>{threads.length}</Text>
        </View>

        {threads.length === 0 ? (
          <View style={styles.emptyCard}>
            <EmptyState
              title="No chats yet"
              message="Find other people, send a friend request, and start chatting."
            />
            <PrimaryButton title="Find people" onPress={() => router.push('/people')} />
          </View>
        ) : (
          threads.map((thread) => (
            <Pressable
              key={thread.thread_id}
              style={styles.row}
              onPress={() => router.push(`/dm/${thread.thread_id}`)}
            >
              <Avatar
                url={thread.avatar_url}
                name={thread.full_name ?? thread.username}
                size={46}
              />
              <View style={styles.rowText}>
                <View style={styles.rowTop}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {thread.full_name ?? thread.username ?? 'Friend'}
                  </Text>
                  <Text style={styles.rowTime}>{formatWhen(thread.last_message_at)}</Text>
                </View>
                <View style={styles.rowTop}>
                  <Text style={styles.rowPreview} numberOfLines={1}>
                    {thread.last_message ?? 'Say hello 👋'}
                  </Text>
                  {thread.unread_count > 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{thread.unread_count}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          ))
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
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
  headerLink: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  body: {
    padding: 14,
    gap: 8,
  },
  supportCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: '#EFF6FF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BFDBFE',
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
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  rowTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  rowPreview: {
    flex: 1,
    fontSize: 13,
    color: colors.muted,
  },
  rowTime: {
    fontSize: 11,
    color: colors.muted,
  },
  chevron: {
    fontSize: 24,
    color: colors.muted,
  },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 14,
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
  sectionCount: {
    fontSize: 12,
    color: colors.muted,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    gap: 10,
    minHeight: 220,
  },
});
