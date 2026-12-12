// send-broadcast
// Admin/manager/staff broadcast to clients (admin: all clients, team roles:
// their manager's clients). Creates the broadcast + recipients, enqueues push
// notifications and lets push-notifications deliver them in batches.
//
// Deploy: supabase functions deploy send-broadcast
// Invoke from the app: supabase.functions.invoke('send-broadcast', { body: { title, body } })
//
// Required env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const MAX_TITLE = 200;
const MAX_BODY = 2000;
const CHUNK = 500;
const COOLDOWN_MS = 60_000;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const authClient = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false },
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function chunkedInsert<T>(rows: T[], insert: (batch: T[]) => Promise<void>) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    await insert(rows.slice(i, i + CHUNK));
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Unauthorized' }, 401);

  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: 'Unauthorized' }, 401);

  const { data: profile } = await admin
    .from('profiles')
    .select('id, role, manager_id, blocked_at')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (!profile) return json({ error: 'Profile missing' }, 403);
  if (profile.role === 'client') return json({ error: 'Clients cannot broadcast' }, 403);
  if (profile.blocked_at) return json({ error: 'Account is blocked' }, 403);

  let payload: { title?: unknown; body?: unknown };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const body = typeof payload.body === 'string' ? payload.body.trim() : '';
  if (!title || !body) return json({ error: 'title and body are required' }, 400);
  if (title.length > MAX_TITLE || body.length > MAX_BODY) {
    return json({ error: `title max ${MAX_TITLE}, body max ${MAX_BODY} characters` }, 400);
  }

  // Simple anti-spam cooldown per sender.
  const { data: last } = await admin
    .from('broadcasts')
    .select('created_at')
    .eq('sender_id', profile.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (last && Date.now() - new Date(last.created_at).getTime() < COOLDOWN_MS) {
    return json({ error: 'Please wait a minute between broadcasts' }, 429);
  }

  const isAdmin = profile.role === 'admin';
  const teamId = profile.role === 'manager' ? profile.id : profile.manager_id;

  if (!isAdmin && !teamId) return json({ error: 'No team assigned' }, 403);

  let clientsQuery = admin
    .from('profiles')
    .select('id')
    .eq('role', 'client')
    .eq('is_active', true)
    .is('blocked_at', null);

  if (!isAdmin) clientsQuery = clientsQuery.eq('manager_id', teamId);

  const { data: clients, error: clientsError } = await clientsQuery;
  if (clientsError) return json({ error: clientsError.message }, 500);
  if (!clients?.length) return json({ error: 'No recipients' }, 400);

  const { data: broadcast, error: broadcastError } = await admin
    .from('broadcasts')
    .insert({
      sender_id: profile.id,
      title,
      body,
      audience: isAdmin ? 'all_clients' : 'team',
    })
    .select('id')
    .single();

  if (broadcastError || !broadcast) {
    return json({ error: broadcastError?.message ?? 'Broadcast insert failed' }, 500);
  }

  await chunkedInsert(clients, async (batch) => {
    const { error } = await admin
      .from('broadcast_recipients')
      .insert(batch.map((client) => ({ broadcast_id: broadcast.id, client_id: client.id })));
    if (error) throw new Error(error.message);
  });

  await chunkedInsert(clients, async (batch) => {
    const { error } = await admin.from('notification_queue').insert(
      batch.map((client) => ({
        kind: 'broadcast',
        payload: {
          broadcast_id: broadcast.id,
          client_id: client.id,
          title,
          body,
        },
      })),
    );
    if (error) throw new Error(error.message);
  });

  return json({ broadcastId: broadcast.id, recipients: clients.length });
});
