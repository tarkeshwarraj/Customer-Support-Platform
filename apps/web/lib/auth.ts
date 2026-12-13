import type { ProfileRow, Role } from '@cs/shared';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function getCurrentProfile(): Promise<ProfileRow | null> {
  // Auth is request-time data. Mark the request boundary before touching the
  // Supabase client (auth-js reads the clock while loading the session, which
  // Next otherwise flags during the prerender pass).
  await connection();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  return (data as ProfileRow | null) ?? null;
}

/** Where a signed-in account starts, on web and after login. */
export function homeForRole(role: Role): string {
  return role === 'client' ? '/chats' : '/inbox';
}

/** Any signed-in, active account. */
export async function requireProfile(): Promise<ProfileRow> {
  const profile = await getCurrentProfile();

  if (!profile) redirect('/login');

  if (profile.blocked_at) {
    redirect('/login?error=' + encodeURIComponent('This account is blocked.'));
  }

  return profile;
}

/** Admin / manager / staff console. Clients are sent to their messenger. */
export async function requireStaffProfile(): Promise<ProfileRow> {
  const profile = await requireProfile();

  if (profile.role === 'client') redirect('/chats');

  return profile;
}

/** Client messenger portal. Staff are sent to the support inbox. */
export async function requireClientProfile(): Promise<ProfileRow> {
  const profile = await requireProfile();

  if (profile.role !== 'client') redirect('/inbox');

  return profile;
}
