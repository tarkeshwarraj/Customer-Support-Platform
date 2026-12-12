import type { ConversationRow } from '@cs/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

type ConversationWithClient = ConversationRow & {
  client: { id: string; full_name: string | null; blocked_at: string | null } | null;
};

export default function InboxScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const [conversations, setConversations] = useState<ConversationWithClient[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from('conversations')
      .select('*, client:profiles!conversations_client_id_fkey(id, full_name, blocked_at)')
      .order('last_message_at', { ascending: false })
      .limit(100);

    if (loadError) setError(loadError.message);
    else setConversations((data ?? []) as ConversationWithClient[]);
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel('inbox')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        () => {
          load();
        },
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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Inbox</Text>
          <Text style={styles.subtitle}>
            {profile?.full_name ?? 'Team'} · {profile?.role}
          </Text>
        </View>
        <Pressable onPress={() => router.push('/profile')} hitSlop={12}>
          <Text style={styles.headerLink}>Profile</Text>
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={conversations}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        contentContainerStyle={
          conversations.length === 0 ? styles.emptyContainer : styles.list
        }
        ListEmptyComponent={
          <EmptyState
            title="No conversations yet"
            message="Client messages will appear here in real time."
          />
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.row}
            onPress={() => router.push(`/conversation/${item.id}`)}
          >
            <View style={styles.rowTop}>
              <Text style={styles.rowTitle}>{item.client?.full_name ?? 'Client'}</Text>
              <Text style={styles.rowTime}>
                {new Date(item.last_message_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
            <View style={styles.rowBottom}>
              <Text
                style={[
                  styles.badge,
                  item.status === 'open'
                    ? styles.badgeOpen
                    : item.status === 'closed'
                      ? styles.badgeClosed
                      : styles.badgeClaimed,
                ]}
              >
                {item.status}
              </Text>
              <Text style={styles.rowMeta}>
                {item.assigned_staff_id ? 'Assigned' : 'Unassigned'}
              </Text>
              {item.client?.blocked_at ? (
                <Text style={styles.rowBlocked}>Blocked</Text>
              ) : null}
            </View>
          </Pressable>
        )}
      />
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
    fontSize: 22,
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
    fontWeight: '700',
    fontSize: 15,
  },
  error: {
    color: colors.danger,
    padding: 16,
  },
  list: {
    padding: 12,
    gap: 8,
  },
  emptyContainer: {
    flexGrow: 1,
  },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    flex: 1,
  },
  rowTime: {
    fontSize: 12,
    color: colors.muted,
  },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  badge: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  badgeOpen: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
  },
  badgeClaimed: {
    backgroundColor: '#DBEAFE',
    color: '#1E40AF',
  },
  badgeClosed: {
    backgroundColor: '#E5E7EB',
    color: '#374151',
  },
  rowMeta: {
    fontSize: 12,
    color: colors.muted,
  },
  rowBlocked: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '600',
  },
});
