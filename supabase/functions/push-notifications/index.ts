// push-notifications
// Drains public.notification_queue and sends Expo push notifications.
//
// Deploy:  supabase functions deploy push-notifications
// Invoke:  only with the service role key (cron/DB webhook) or x-cron-secret.
// Schedule (example, via pg_cron + pg_net or an external cron):
//   every minute -> POST /functions/v1/push-notifications
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Optional env: EXPO_ACCESS_TOKEN, CRON_SECRET

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EXPO_ACCESS_TOKEN = Deno.env.get('EXPO_ACCESS_TOKEN');
const CRON_SECRET = Deno.env.get('CRON_SECRET');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 5;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

type QueueRow = {
  id: number;
  kind:
    | 'new_message'
    | 'broadcast'
    | 'conversation_assigned'
    | 'dm_message'
    | 'friend_request'
    | 'friend_accepted';
  payload: {
    message_id?: string;
    conversation_id?: string;
    sender_id?: string;
    client_id?: string;
    manager_id?: string;
    preview?: string;
    broadcast_id?: string;
    title?: string;
    body?: string;
    thread_id?: string;
    recipient_id?: string;
    sender_name?: string;
    request_id?: string;
    requester_id?: string;
    requester_name?: string;
    accepter_id?: string;
    accepter_name?: string;
  };
  attempts: number;
};

type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: Record<string, unknown>;
  channelId: string;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function jwtRole(authorization: string | null): string | null {
  if (!authorization?.startsWith('Bearer ')) return null;
  const part = authorization.slice('Bearer '.length).split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

function isAuthorized(req: Request): boolean {
  if (jwtRole(req.headers.get('authorization')) === 'service_role') return true;
  if (CRON_SECRET && req.headers.get('x-cron-secret') === CRON_SECRET) return true;
  return false;
}

async function sendExpoPush(messages: ExpoMessage[]): Promise<void> {
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(chunk),
    });

    if (!response.ok) {
      throw new Error(`Expo push failed: ${response.status} ${await response.text()}`);
    }

    const result = await response.json();
    const tickets: Array<{ status: string; details?: { error?: string } }> = result.data ?? [];

    // Drop tokens Expo no longer recognizes so the table doesn't rot.
    const deadTokens: string[] = [];
    tickets.forEach((ticket, index) => {
      if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
        deadTokens.push(chunk[index].to);
      }
    });

    if (deadTokens.length > 0) {
      await supabase.from('push_tokens').delete().in('expo_token', deadTokens);
    }
  }
}

async function handleNewMessage(row: QueueRow): Promise<ExpoMessage[]> {
  const { conversation_id: conversationId, sender_id: senderId, preview } = row.payload;
  if (!conversationId || !senderId) return [];

  const [{ data: conversation }, { data: sender }] = await Promise.all([
    supabase
      .from('conversations')
      .select('id, client_id, manager_id')
      .eq('id', conversationId)
      .maybeSingle(),
    supabase.from('profiles').select('id, role, full_name').eq('id', senderId).maybeSingle(),
  ]);

  if (!conversation || !sender) return [];

  // Client wrote -> notify the whole team (any staff can attend).
  // Support side wrote -> notify the client.
  let recipientIds: string[];
  if (sender.role === 'client') {
    const { data: team } = await supabase
      .from('profiles')
      .select('id')
      .in('role', ['manager', 'staff'])
      .or(`id.eq.${conversation.manager_id},manager_id.eq.${conversation.manager_id}`);
    recipientIds = (team ?? []).map((member) => member.id);
  } else {
    recipientIds = [conversation.client_id];
  }

  if (recipientIds.length === 0) return [];

  const { data: tokens } = await supabase
    .from('push_tokens')
    .select('expo_token')
    .in('user_id', recipientIds);

  if (!tokens?.length) return [];

  const title = sender.role === 'client'
    ? `New message from ${sender.full_name ?? 'a client'}`
    : `${sender.full_name ?? 'Support'} replied`;

  return tokens.map((token) => ({
    to: token.expo_token,
    title,
    body: preview || 'New message',
    sound: 'default',
    channelId: 'messages',
    data: { conversationId },
  }));
}

async function handleBroadcast(row: QueueRow): Promise<ExpoMessage[]> {
  const { client_id: clientId, broadcast_id: broadcastId, title, body } = row.payload;
  if (!clientId || !title || !body) return [];

  const { data: tokens } = await supabase
    .from('push_tokens')
    .select('expo_token')
    .eq('user_id', clientId);

  if (!tokens?.length) return [];

  return tokens.map((token) => ({
    to: token.expo_token,
    title,
    body,
    sound: 'default',
    channelId: 'announcements',
    data: { broadcastId },
  }));
}

/** Pushes a single notification to every device of one user. */
async function pushToUser(
  userId: string | undefined,
  title: string,
  body: string,
  channelId: 'messages' | 'announcements',
  data: Record<string, unknown>,
): Promise<ExpoMessage[]> {
  if (!userId) return [];

  const { data: tokens } = await supabase
    .from('push_tokens')
    .select('expo_token')
    .eq('user_id', userId);

  if (!tokens?.length) return [];

  return tokens.map((token) => ({
    to: token.expo_token,
    title,
    body,
    sound: 'default',
    channelId,
    data,
  }));
}

async function handleDmMessage(row: QueueRow): Promise<ExpoMessage[]> {
  const { recipient_id: recipientId, thread_id: threadId, sender_name: senderName } = row.payload;
  if (!recipientId || !threadId) return [];

  return pushToUser(
    recipientId,
    senderName ?? 'New message',
    row.payload.preview || 'New message',
    'messages',
    { threadId },
  );
}

async function handleFriendRequest(row: QueueRow): Promise<ExpoMessage[]> {
  const { recipient_id: recipientId, requester_name: requesterName } = row.payload;
  if (!recipientId) return [];

  return pushToUser(
    recipientId,
    'New friend request',
    `${requesterName ?? 'Someone'} sent you a friend request`,
    'announcements',
    { friendRequests: true },
  );
}

async function handleFriendAccepted(row: QueueRow): Promise<ExpoMessage[]> {
  const { recipient_id: recipientId, accepter_name: accepterName, thread_id: threadId } = row.payload;
  if (!recipientId) return [];

  return pushToUser(
    recipientId,
    'Friend request accepted',
    `${accepterName ?? 'Your new friend'} accepted your friend request`,
    'announcements',
    threadId ? { threadId } : {},
  );
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!isAuthorized(req)) return json({ error: 'Unauthorized' }, 401);

  // Claim a small batch. Concurrent runs are rare (single cron), so a plain
  // select + per-row completion is enough for the MVP.
  const { data: rows, error } = await supabase
    .from('notification_queue')
    .select('id, kind, payload, attempts')
    .is('processed_at', null)
    .lt('attempts', MAX_ATTEMPTS)
    .order('created_at')
    .limit(BATCH_SIZE);

  if (error) return json({ error: error.message }, 500);

  let sent = 0;
  let failed = 0;

  for (const row of (rows ?? []) as QueueRow[]) {
    try {
      const messages = row.kind === 'new_message'
        ? await handleNewMessage(row)
        : row.kind === 'broadcast'
        ? await handleBroadcast(row)
        : row.kind === 'dm_message'
        ? await handleDmMessage(row)
        : row.kind === 'friend_request'
        ? await handleFriendRequest(row)
        : row.kind === 'friend_accepted'
        ? await handleFriendAccepted(row)
        : [];
      if (messages.length > 0) {
        await sendExpoPush(messages);
        sent += messages.length;
      }
      await supabase
        .from('notification_queue')
        .update({ processed_at: new Date().toISOString() })
        .eq('id', row.id);
    } catch (err) {
      failed += 1;
      console.error(`notification ${row.id} failed:`, err);
      await supabase
        .from('notification_queue')
        .update({ attempts: row.attempts + 1 })
        .eq('id', row.id);
    }
  }

  return json({ processed: rows?.length ?? 0, sent, failed });
});
