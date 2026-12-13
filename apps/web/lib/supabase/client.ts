import { createBrowserClient } from '@supabase/ssr';

let client: ReturnType<typeof createBrowserClient> | null = null;

/**
 * Browser Supabase client. It shares the auth cookies written by the server so
 * realtime subscriptions and client-side writes run as the signed-in user
 * (RLS still decides what is allowed).
 *
 * Call this only from effects/handlers - never during SSR render.
 */
export function getSupabaseBrowserClient() {
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }

  client = createBrowserClient(url, key);
  return client;
}
