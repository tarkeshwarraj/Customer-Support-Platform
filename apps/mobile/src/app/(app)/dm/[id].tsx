import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '@/components/avatar';
import { ChatRoom } from '@/components/chat/chat-room';
import { BackButton, CenteredSpinner, colors, EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

type DmThread = {
  id: string;
  user_a: string;
  user_b: string;
};

type PublicProfile = {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

export default function DirectMessageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const [other, setOther] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id || !session) return;
    let active = true;

    const load = async () => {
      const { data: thread, error: threadError } = await supabase
        .from('dm_threads')
        .select('id, user_a, user_b')
        .eq('id', id)
        .maybeSingle<DmThread>();

      if (!active) return;
      if (threadError || !thread) {
        setError(threadError?.message ?? 'This conversation is not available.');
        setLoading(false);
        return;
      }

      const otherId = thread.user_a === session.user.id ? thread.user_b : thread.user_a;
      const { data: person, error: personError } = await supabase
        .from('public_profiles')
        .select('id, full_name, username, avatar_url')
        .eq('id', otherId)
        .maybeSingle<PublicProfile>();

      if (!active) return;
      if (personError || !person) {
        setError(personError?.message ?? 'This person is not available.');
      } else {
        setOther(person);
      }
      setLoading(false);
    };

    load();
    return () => {
      active = false;
    };
  }, [id, session]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CenteredSpinner />
      </SafeAreaView>
    );
  }

  if (error || !other || !id) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
        </View>
        <EmptyState title="Chat unavailable" message={error ?? 'This conversation is not available.'} />
      </SafeAreaView>
    );
  }

  const name = other.full_name ?? other.username ?? 'Friend';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ChatRoom
        table="dm_messages"
        foreignKey="thread_id"
        id={id}
        markRead={() => supabase.rpc('mark_dm_read', { p_thread: id })}
        header={
          <View style={styles.header}>
            <BackButton onPress={() => router.back()} />
            <Avatar url={other.avatar_url} name={name} size={38} />
            <View style={styles.headerText}>
              <Text style={styles.title} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {other.username ? `@${other.username}` : 'Direct message'}
              </Text>
            </View>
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
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
});
