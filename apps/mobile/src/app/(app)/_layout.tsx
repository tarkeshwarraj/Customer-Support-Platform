import { Redirect, Stack } from 'expo-router';
import { CenteredSpinner } from '@/components/ui';
import { useAuth } from '@/providers/auth-provider';

export default function AppLayout() {
  const { session, profile, loading } = useAuth();

  if (loading || (session && !profile)) return <CenteredSpinner />;
  if (!session) return <Redirect href="/sign-in" />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
