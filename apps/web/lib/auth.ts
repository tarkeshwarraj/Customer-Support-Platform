import type { ProfileRow } from '@cs/shared';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export async function getCurrentProfile(): Promise<ProfileRow | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  return (data as ProfileRow | null) ?? null;
}

/** Use at the top of every protected page/layout. */
export async function requireProfile(): Promise<ProfileRow> {
  const profile = await getCurrentProfile();

  if (!profile) redirect('/login');

  if (profile.role === 'client') {
    redirect(
      '/login?error=' + encodeURIComponent('Client accounts cannot access the admin console.'),
    );
  }

  if (profile.blocked_at) {
    redirect('/login?error=' + encodeURIComponent('This account is blocked.'));
  }

  return profile;
}
