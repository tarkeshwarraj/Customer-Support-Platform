import type { ConversationRow } from '@cs/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatRoom } from '@/components/chat/chat-room';
import { CenteredSpinner, colors } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

export default function ClientChatScreen() {
  const { profile } = useAuth();
  const [conversation, setConversation] = useState<ConversationRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .rpc('get_or_create_my_conversation')
      .then(({ data, error: rpcError }) => {
        if (rpcError) setError(rpcError.message);
        else setConversation(data as ConversationRow);
      });
  }, []);

  if (!conversation) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {error ? <Text style={styles.error}>{error}</Text> : <CenteredSpinner />}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ChatRoom
        table="messages"
        foreignKey="conversation_id"
        id={conversation.id}
        disabled={Boolean(profile?.blocked_at)}
        disabledMessage="Your account is blocked. Contact support."
        markRead={() => supabase.rpc('mark_conversation_read', { p_conversation: conversation.id })}
        header={
          <View style={styles.header}>
            <Text style={styles.title}>Support</Text>
            <Text style={styles.subtitle}>
              {conversation.status === 'claimed'
                ? 'An agent is handling your chat'
                : 'We reply as soon as possible'}
            </Text>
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
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  error: {
    padding: 24,
    color: colors.danger,
  },
});
