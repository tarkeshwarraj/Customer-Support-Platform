import type { ConversationRow } from '@cs/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatRoom } from '@/components/chat/chat-room';
import { BackButton, CenteredSpinner, colors } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

type ConversationWithClient = ConversationRow & {
  client: { id: string; full_name: string | null; blocked_at: string | null } | null;
};

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const [conversation, setConversation] = useState<ConversationWithClient | null>(null);
  const [claiming, setClaiming] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('conversations')
      .select('*, client:profiles!conversations_client_id_fkey(id, full_name, blocked_at)')
      .eq('id', id)
      .single();
    setConversation((data as ConversationWithClient) ?? null);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const claim = async () => {
    setClaiming(true);
    await supabase.rpc('claim_conversation', { p_conversation: id });
    await load();
    setClaiming(false);
  };

  if (!conversation) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CenteredSpinner />
      </SafeAreaView>
    );
  }

  const claimedByOther =
    Boolean(conversation.assigned_staff_id) && conversation.assigned_staff_id !== profile?.id;
  const canClaim = !conversation.assigned_staff_id && profile?.role !== 'client';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ChatRoom
        table="messages"
        foreignKey="conversation_id"
        id={conversation.id}
        disabled={claimedByOther}
        disabledMessage="Another staff member is handling this conversation."
        markRead={() => supabase.rpc('mark_conversation_read', { p_conversation: conversation.id })}
        header={
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <BackButton onPress={() => router.back()} />
              <Text style={styles.title}>{conversation.client?.full_name ?? 'Client'}</Text>
              <View style={styles.spacer} />
            </View>
            <View style={styles.headerBottom}>
              <Text style={styles.subtitle}>
                {conversation.status}
                {conversation.assigned_staff_id
                  ? conversation.assigned_staff_id === profile?.id
                    ? ' · you are handling this'
                    : ' · handled by another staff member'
                  : ' · unassigned'}
              </Text>
              {canClaim ? (
                <Pressable onPress={claim} disabled={claiming} hitSlop={8}>
                  <Text style={styles.claim}>{claiming ? 'Claiming…' : 'Claim'}</Text>
                </Pressable>
              ) : null}
            </View>
            {conversation.client?.blocked_at ? (
              <Text style={styles.blocked}>This client is blocked.</Text>
            ) : null}
          </View>
        }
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
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 4,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  spacer: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  headerBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingLeft: 36,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    textTransform: 'capitalize',
  },
  claim: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 13,
  },
  blocked: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '600',
    paddingLeft: 36,
  },
});
