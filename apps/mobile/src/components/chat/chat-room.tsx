import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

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
  header: ReactNode;
  disabled?: boolean;
  disabledMessage?: string;
  /** Optional RPC that marks the thread as read. */
  markRead?: () => PromiseLike<unknown>;
};

export function ChatRoom({
  table,
  foreignKey,
  id,
  header,
  disabled = false,
  disabledMessage,
  markRead,
}: ChatRoomProps) {
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  // Keep the latest callback without re-subscribing on every render.
  const markReadRef = useRef(markRead);
  markReadRef.current = markRead;

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data } = await supabase
        .from(table)
        .select('*')
        .eq(foreignKey, id)
        .order('created_at', { ascending: false })
        .limit(200);
      if (active && data) setMessages(data as ChatMessage[]);
      await markReadRef.current?.();
    };
    load();

    const channel = supabase
      .channel(`${table}:${id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table,
          filter: `${foreignKey}=eq.${id}`,
        },
        (payload) => {
          const incoming = payload.new as ChatMessage;
          setMessages((current) =>
            current.some((message) => message.id === incoming.id)
              ? current
              : [incoming, ...current],
          );
          markReadRef.current?.();
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [table, foreignKey, id]);

  const send = async () => {
    const body = draft.trim();
    if (!body || !session || sending || disabled) return;
    setSending(true);
    setDraft('');
    const { error } = await supabase
      .from(table)
      .insert({ [foreignKey]: id, sender_id: session.user.id, body });
    if (error) setDraft(body);
    setSending(false);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {header}
      <FlatList
        data={messages}
        inverted
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={styles.empty}>No messages yet. Say hello!</Text>
        }
        renderItem={({ item }) => {
          if (item.type === 'system') {
            return <Text style={styles.system}>{item.body}</Text>;
          }
          const mine = item.sender_id === session?.user.id;
          return (
            <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
              <Text style={mine ? styles.textMine : styles.textOther}>{item.body}</Text>
              <Text style={[styles.time, mine ? styles.timeMine : styles.timeOther]}>
                {new Date(item.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Text>
            </View>
          );
        }}
      />
      {disabled ? (
        <Text style={styles.disabled}>
          {disabledMessage ?? 'You cannot send messages right now.'}
        </Text>
      ) : (
        <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Type a message..."
            placeholderTextColor={colors.muted}
            multiline
            maxLength={4000}
          />
          <Pressable
            onPress={send}
            disabled={sending || !draft.trim()}
            style={[styles.send, (sending || !draft.trim()) && styles.sendDisabled]}
          >
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    padding: 16,
    gap: 8,
    flexGrow: 1,
  },
  empty: {
    textAlign: 'center',
    color: colors.muted,
    marginTop: 24,
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  textMine: {
    color: colors.primaryText,
    fontSize: 15,
  },
  textOther: {
    color: colors.text,
    fontSize: 15,
  },
  time: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  timeMine: {
    color: 'rgba(255,255,255,0.75)',
  },
  timeOther: {
    color: colors.muted,
  },
  system: {
    textAlign: 'center',
    color: colors.muted,
    fontSize: 12,
    marginVertical: 4,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 42,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 21,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.background,
  },
  send: {
    backgroundColor: colors.primary,
    borderRadius: 21,
    paddingHorizontal: 18,
    paddingVertical: 11,
    marginBottom: 0,
  },
  sendDisabled: {
    opacity: 0.45,
  },
  sendText: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  disabled: {
    textAlign: 'center',
    color: colors.muted,
    padding: 18,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
