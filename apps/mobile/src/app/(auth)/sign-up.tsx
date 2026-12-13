import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, ErrorText, Field, PrimaryButton } from '@/components/ui';
import { supabase } from '@/lib/supabase';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

type UsernameState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export default function SignUpScreen() {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [usernameState, setUsernameState] = useState<UsernameState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handle = username.trim().toLowerCase();

  useEffect(() => {
    if (!handle) {
      setUsernameState('idle');
      return;
    }
    if (!USERNAME_PATTERN.test(handle)) {
      setUsernameState('invalid');
      return;
    }

    setUsernameState('checking');
    let active = true;
    const timer = setTimeout(async () => {
      const { data, error: rpcError } = await supabase.rpc('is_username_available', {
        p_username: handle,
      });
      if (!active) return;
      setUsernameState(rpcError ? 'idle' : data ? 'available' : 'taken');
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handle]);

  const submit = async () => {
    setError(null);
    setNotice(null);

    if (handle && usernameState !== 'available') {
      setError('Choose an available username, or leave it empty.');
      return;
    }

    setLoading(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          ...(handle ? { username: handle } : {}),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        },
      },
    });
    if (signUpError) {
      setError(signUpError.message);
    } else if (!data.session) {
      setNotice('Account created. Check your email to confirm it, then sign in.');
    }
    setLoading(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Create account</Text>
        <Text style={styles.subtitle}>Chat with support and with other clients.</Text>

        <Field
          label="Full name"
          value={fullName}
          onChangeText={setFullName}
          autoComplete="name"
          placeholder="Your name"
        />
        <Field
          label="Username (optional)"
          value={username}
          onChangeText={(value) => setUsername(value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="your_handle"
          maxLength={20}
        />
        {usernameState === 'checking' ? (
          <Text style={styles.hintMuted}>Checking availability...</Text>
        ) : null}
        {usernameState === 'available' ? (
          <Text style={styles.hintSuccess}>@{handle} is available</Text>
        ) : null}
        {usernameState === 'taken' ? (
          <Text style={styles.hintError}>@{handle} is already taken</Text>
        ) : null}
        {usernameState === 'invalid' ? (
          <Text style={styles.hintError}>Use 3-20 characters: a-z, 0-9 or _</Text>
        ) : null}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          placeholder="you@example.com"
        />
        <Field
          label="Phone (optional)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+91 90000 00000"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="At least 6 characters"
        />

        <ErrorText>{error}</ErrorText>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <PrimaryButton
          title="Sign up"
          onPress={submit}
          loading={loading}
          disabled={
            !fullName.trim() ||
            !email.trim() ||
            password.length < 6 ||
            (handle.length > 0 && usernameState !== 'available')
          }
        />

        <Link href="/sign-in" style={styles.link}>
          Already have an account? Sign in
        </Link>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 15,
    color: colors.muted,
    marginTop: 6,
    marginBottom: 24,
  },
  hintMuted: {
    color: colors.muted,
    fontSize: 12,
    marginTop: -8,
    marginBottom: 10,
  },
  hintSuccess: {
    color: colors.success,
    fontSize: 12,
    marginTop: -8,
    marginBottom: 10,
  },
  hintError: {
    color: colors.danger,
    fontSize: 12,
    marginTop: -8,
    marginBottom: 10,
  },
  notice: {
    color: colors.success,
    fontSize: 14,
    marginBottom: 10,
  },
  link: {
    marginTop: 20,
    textAlign: 'center',
    color: colors.primary,
    fontWeight: '600',
  },
});
