import { Redirect } from 'expo-router';
import { CenteredSpinner } from '@/components/ui';
import { homeRouteForRole } from '@/lib/home-route';
import { useAuth } from '@/providers/auth-provider';

export default function Index() {
  const { session, profile, loading } = useAuth();

  if (loading || (session && !profile)) return <CenteredSpinner />;
  if (!session) return <Redirect href="/sign-in" />;
  return <Redirect href={homeRouteForRole(profile!.role)} />;
}
