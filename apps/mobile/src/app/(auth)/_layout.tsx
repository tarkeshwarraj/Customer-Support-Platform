import { Redirect, Stack } from 'expo-router';
import { CenteredSpinner } from '@/components/ui';
import { homeRouteForRole } from '@/lib/home-route';
import { useAuth } from '@/providers/auth-provider';

export default function AuthLayout() {
  const { session, profile, loading } = useAuth();

  if (loading || (session && !profile)) return <CenteredSpinner />;
  if (session && profile) return <Redirect href={homeRouteForRole(profile.role)} />;

  return <Stack screenOptions={{ headerShown: false }} />;
}
