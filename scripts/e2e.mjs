// End-to-end test of the support platform against the local Supabase stack.
//
// Run:  pnpm test:e2e
//
// It exercises the real APIs (GoTrue, PostgREST + RLS, Edge Functions) with
// real user JWTs - the same calls the mobile and web apps make:
//   signup -> auto manager assignment -> client chat -> team isolation ->
//   claim -> reply -> broadcasts -> client messenger (friends + DMs) ->
//   push queue -> blocking rules -> audit.
//
// Requires the local stack (`npx supabase start`). Test users use @e2e.test
// emails and are removed automatically at the start of the next run.

import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

const PASSWORD = 'e2e-password-123';
const TEST_DOMAIN = '@e2e.test';

const admin = createClient(URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let passed = 0;
const failures = [];

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  \u2714 ${name}`);
  } else {
    failures.push(name);
    console.log(`  \u2718 ${name}${details ? ` - ${details}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

function firstRow(data) {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

async function createUser(email, fullName) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) throw new Error(`createUser ${email}: ${error?.message}`);
  return data.user;
}

async function signIn(email) {
  const client = createClient(URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`signIn ${email}: ${error.message}`);
  return client;
}

async function getProfile(id) {
  const { data, error } = await admin.from('profiles').select('*').eq('id', id).single();
  if (error) throw new Error(`getProfile ${id}: ${error.message}`);
  return data;
}

async function setProfile(id, patch) {
  const { error } = await admin.from('profiles').update(patch).eq('id', id);
  if (error) throw new Error(`setProfile ${id}: ${error.message}`);
}

async function accessToken(client) {
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session) throw new Error('No session');
  return session.access_token;
}

async function callFunction(name, token, body) {
  const response = await fetch(`${URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}

async function cleanup() {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw new Error(`listUsers: ${error.message}`);
  const stale = data.users.filter((user) => user.email?.endsWith(TEST_DOMAIN));
  for (const user of stale) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw new Error(`deleteUser ${user.email}: ${deleteError.message}`);
  }
  if (stale.length > 0) console.log(`  (removed ${stale.length} users from a previous run)`);
}

async function main() {
  section('Setup');
  await cleanup();

  // Managers first, so clients are auto-assigned when they sign up.
  const adminUser = await createUser(`admin${TEST_DOMAIN}`, 'E2E Admin');
  const managerA = await createUser(`manager-a${TEST_DOMAIN}`, 'E2E Manager A');
  const managerB = await createUser(`manager-b${TEST_DOMAIN}`, 'E2E Manager B');
  await setProfile(adminUser.id, { role: 'admin' });
  await setProfile(managerA.id, { role: 'manager' });
  await setProfile(managerB.id, { role: 'manager' });

  const clientA = await createUser(`client-a${TEST_DOMAIN}`, 'E2E Client A');
  const clientB = await createUser(`client-b${TEST_DOMAIN}`, 'E2E Client B');

  const profileA = await getProfile(clientA.id);
  const profileB = await getProfile(clientB.id);

  check('clients are auto-assigned to a manager on signup', Boolean(profileA.manager_id && profileB.manager_id));
  check('clients are balanced across managers (least-load)', profileA.manager_id !== profileB.manager_id);

  const teamAClient = profileA.manager_id === managerA.id ? clientA : clientB;
  const teamBClient = teamAClient.id === clientA.id ? clientB : clientA;

  const staffA = await createUser(`staff-a${TEST_DOMAIN}`, 'E2E Staff A');
  const staffB = await createUser(`staff-b${TEST_DOMAIN}`, 'E2E Staff B');
  await setProfile(staffA.id, { role: 'staff', manager_id: managerA.id });
  await setProfile(staffB.id, { role: 'staff', manager_id: managerB.id });

  section('Login');
  const adminSession = await signIn(`admin${TEST_DOMAIN}`);
  const managerASession = await signIn(`manager-a${TEST_DOMAIN}`);
  const staffASession = await signIn(`staff-a${TEST_DOMAIN}`);
  const staffBSession = await signIn(`staff-b${TEST_DOMAIN}`);
  const teamAClientSession = await signIn(teamAClient.email);
  const teamBClientSession = await signIn(teamBClient.email);
  check('all roles can sign in', Boolean(adminSession && managerASession && staffASession && staffBSession && teamAClientSession && teamBClientSession));

  section('Client chat');
  const { data: conversationData, error: conversationError } =
    await teamAClientSession.rpc('get_or_create_my_conversation');
  const conversation = firstRow(conversationData);
  check('client can open a conversation', Boolean(conversation?.id), conversationError?.message);

  const { data: conversationAgain } = await teamAClientSession.rpc('get_or_create_my_conversation');
  check('opening the chat again reuses the conversation', firstRow(conversationAgain)?.id === conversation.id);

  const { error: sendError } = await teamAClientSession
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_id: teamAClient.id,
      body: 'Hello, I need help with my order',
    });
  check('client can send a message', !sendError, sendError?.message);

  const { data: queueRows } = await admin
    .from('notification_queue')
    .select('kind, payload')
    .eq('kind', 'new_message')
    .order('created_at', { ascending: false })
    .limit(20);
  check(
    'a client message queues a push notification',
    (queueRows ?? []).some((row) => row.payload.conversation_id === conversation.id),
  );

  section('Team isolation & claim');
  const { data: staffAView } = await staffASession
    .from('conversations')
    .select('*, client:profiles!conversations_client_id_fkey(id, full_name)')
    .eq('id', conversation.id);
  check(
    'same-team staff sees the conversation (client join works)',
    staffAView?.length === 1 && Boolean(staffAView[0].client?.full_name),
  );

  const { data: staffBView } = await staffBSession
    .from('conversations')
    .select('id')
    .eq('id', conversation.id);
  check('other-team staff cannot see the conversation', (staffBView ?? []).length === 0);

  const { data: otherClientView } = await teamBClientSession
    .from('conversations')
    .select('id')
    .eq('id', conversation.id);
  check('another client cannot see the conversation', (otherClientView ?? []).length === 0);

  const { error: staffBClaimError } = await staffBSession.rpc('claim_conversation', {
    p_conversation: conversation.id,
  });
  check('other-team staff cannot claim', Boolean(staffBClaimError));

  const { data: claimData, error: claimError } = await staffASession.rpc('claim_conversation', {
    p_conversation: conversation.id,
  });
  check(
    'same-team staff can claim',
    !claimError && firstRow(claimData)?.assigned_staff_id === staffA.id,
    claimError?.message,
  );

  const { error: secondClaimError } = await staffASession.rpc('claim_conversation', {
    p_conversation: conversation.id,
  });
  check('a claimed conversation cannot be claimed twice', Boolean(secondClaimError));

  const { error: replyError } = await staffASession.from('messages').insert({
    conversation_id: conversation.id,
    sender_id: staffA.id,
    body: 'Hi! I can help with that.',
  });
  check('the claiming staff member can reply', !replyError, replyError?.message);

  const { data: clientMessages } = await teamAClientSession
    .from('messages')
    .select('body')
    .eq('conversation_id', conversation.id);
  check('client sees both messages', (clientMessages ?? []).length === 2);

  section('Broadcasts');
  const adminToken = await accessToken(adminSession);
  const broadcast = await callFunction('send-broadcast', adminToken, {
    title: 'E2E announcement',
    body: 'Hello every client',
  });
  check('admin broadcast succeeds', broadcast.status === 200, JSON.stringify(broadcast.json));
  check(
    'admin broadcast reaches every client',
    broadcast.json?.recipients === 2,
    `recipients=${broadcast.json?.recipients}`,
  );

  const staffAToken = await accessToken(staffASession);
  const teamBroadcast = await callFunction('send-broadcast', staffAToken, {
    title: 'Team A only',
    body: 'Hello team A clients',
  });
  check('staff broadcast succeeds', teamBroadcast.status === 200, JSON.stringify(teamBroadcast.json));
  check(
    'staff broadcast is limited to their team',
    teamBroadcast.json?.recipients === 1,
    `recipients=${teamBroadcast.json?.recipients}`,
  );

  const { data: clientABroadcasts } = await teamAClientSession.from('broadcasts').select('title');
  check('client sees broadcasts addressed to them', (clientABroadcasts ?? []).length === 2);

  const { data: clientBBroadcasts } = await teamBClientSession.from('broadcasts').select('title');
  check('client does not see the other team broadcast', (clientBBroadcasts ?? []).length === 1);

  section('Client messenger');
  const { data: updatedProfile, error: profileUpdateError } = await teamAClientSession
    .from('profiles')
    .update({ username: 'e2e_client_a', phone: '+91 90000 11111', bio: 'E2E client' })
    .eq('id', teamAClient.id)
    .select('id, username, phone, full_name')
    .single();
  check(
    'client can edit their profile (username, phone, bio)',
    !profileUpdateError && updatedProfile?.username === 'e2e_client_a',
    profileUpdateError?.message,
  );

  const { data: nameSearch } = await teamBClientSession.rpc('search_people', {
    p_query: updatedProfile?.full_name ?? 'E2E Client',
  });
  check(
    'search finds a client by name',
    (nameSearch ?? []).some((person) => person.user_id === teamAClient.id),
  );

  const { data: emailSearch } = await teamBClientSession.rpc('search_people', {
    p_query: teamAClient.email,
  });
  check(
    'search finds a client by exact email',
    (emailSearch ?? []).some((person) => person.user_id === teamAClient.id),
  );

  const { data: handleSearch } = await teamBClientSession.rpc('search_people', {
    p_query: 'e2e_client_a',
  });
  check(
    'search finds a client by username',
    (handleSearch ?? []).some((person) => person.user_id === teamAClient.id),
  );

  const { data: phoneSearch } = await teamBClientSession.rpc('search_people', {
    p_query: '11111',
  });
  check(
    'search finds a client by phone digits',
    (phoneSearch ?? []).some((person) => person.user_id === teamAClient.id),
  );

  const { data: suggestions } = await teamBClientSession.rpc('suggested_people');
  check(
    'suggested people include other clients',
    (suggestions ?? []).some((person) => person.user_id === teamAClient.id),
  );

  const { data: requestId, error: requestError } = await teamBClientSession.rpc(
    'send_friend_request',
    { p_target: teamAClient.id },
  );
  check('client can send a friend request', !requestError && Boolean(requestId), requestError?.message);

  const { error: duplicateError } = await teamBClientSession.rpc('send_friend_request', {
    p_target: teamAClient.id,
  });
  check('duplicate friend requests are rejected', Boolean(duplicateError));

  const { data: incoming } = await teamAClientSession.rpc('list_friend_requests');
  check(
    'the addressee sees the incoming request',
    (incoming ?? []).some(
      (request) => request.request_id === requestId && request.direction === 'incoming',
    ),
  );

  const { data: threadId, error: acceptError } = await teamAClientSession.rpc(
    'respond_friend_request',
    { p_request: requestId, p_accept: true },
  );
  check('accepting creates a DM thread', !acceptError && typeof threadId === 'string', acceptError?.message);

  const { error: dmError } = await teamAClientSession.from('dm_messages').insert({
    thread_id: threadId,
    sender_id: teamAClient.id,
    body: 'Hey, how are you?',
  });
  check('friends can send direct messages', !dmError, dmError?.message);

  const { data: teamBThreads } = await teamBClientSession.rpc('list_dm_threads');
  const teamBThread = (teamBThreads ?? []).find((thread) => thread.thread_id === threadId);
  check(
    'the recipient sees the DM with one unread',
    teamBThread?.unread_count === 1 && teamBThread?.last_message === 'Hey, how are you?',
  );

  const { data: staffDmView } = await staffASession
    .from('dm_messages')
    .select('id')
    .eq('thread_id', threadId);
  check('staff cannot read client DMs', (staffDmView ?? []).length === 0);

  await teamBClientSession.rpc('mark_dm_read', { p_thread: threadId });
  const { data: afterRead } = await teamBClientSession.rpc('list_dm_threads');
  check(
    'opening a DM clears the unread count',
    (afterRead ?? []).find((thread) => thread.thread_id === threadId)?.unread_count === 0,
  );

  const { error: nonFriendDmError } = await staffASession.rpc('get_or_create_dm_thread', {
    p_other: teamBClient.id,
  });
  check('non-friends cannot open a DM', Boolean(nonFriendDmError));

  const { data: messengerQueue } = await admin
    .from('notification_queue')
    .select('kind')
    .in('kind', ['friend_request', 'friend_accepted', 'dm_message']);
  check(
    'messenger events are queued for push',
    new Set((messengerQueue ?? []).map((row) => row.kind)).size === 3,
  );

  section('Push worker');
  const pendingBefore = await admin
    .from('notification_queue')
    .select('*', { count: 'exact', head: true })
    .is('processed_at', null);
  check('notification queue has work', (pendingBefore.count ?? 0) > 0);

  const push = await callFunction('push-notifications', SERVICE_ROLE_KEY);
  check('push worker runs', push.status === 200, JSON.stringify(push.json));

  const pendingAfter = await admin
    .from('notification_queue')
    .select('*', { count: 'exact', head: true })
    .is('processed_at', null);
  check('push queue is drained', (pendingAfter.count ?? 0) === 0, `pending=${pendingAfter.count}`);

  section('Push tokens');
  const { error: tokenError } = await teamAClientSession.from('push_tokens').insert({
    user_id: teamAClient.id,
    expo_token: `ExponentPushToken[e2e-${Date.now()}]`,
    platform: 'android',
  });
  check('client can register a push token', !tokenError, tokenError?.message);

  const { data: staffTokens } = await staffASession
    .from('push_tokens')
    .select('id')
    .eq('user_id', teamAClient.id);
  check('staff cannot read a client push token', (staffTokens ?? []).length === 0);

  section('Blocking rules');
  const { data: staffBlockAttempt } = await staffASession
    .from('profiles')
    .update({ blocked_at: new Date().toISOString() })
    .eq('id', teamAClient.id)
    .select('id');
  check(
    'staff cannot block a client',
    (staffBlockAttempt ?? []).length === 0 && (await getProfile(teamAClient.id)).blocked_at === null,
  );

  const { data: managerBlock } = await managerASession
    .from('profiles')
    .update({ blocked_at: new Date().toISOString(), blocked_by: managerA.id })
    .eq('id', teamAClient.id)
    .select('id');
  check(
    'manager can block their own client',
    (managerBlock ?? []).length === 1 && (await getProfile(teamAClient.id)).blocked_at !== null,
  );

  const { error: blockedSendError } = await teamAClientSession.from('messages').insert({
    conversation_id: conversation.id,
    sender_id: teamAClient.id,
    body: 'Can I still write?',
  });
  check('a blocked client cannot send messages', Boolean(blockedSendError), blockedSendError?.message);

  section('Admin console queries');
  const { data: peopleList, error: peopleError } = await adminSession
    .from('profiles')
    .select('*')
    .limit(200);
  const { data: managerList, error: managerError } = await adminSession
    .from('profiles')
    .select('id, full_name, email')
    .eq('role', 'manager');
  const managerById = new Map((managerList ?? []).map((manager) => [manager.id, manager]));
  const teamAClientProfile = await getProfile(teamAClient.id);
  check(
    'users page data loads and resolves managers',
    !peopleError &&
      !managerError &&
      (peopleList ?? []).length > 0 &&
      Boolean(managerById.get(teamAClientProfile.manager_id)?.id),
    peopleError?.message ?? managerError?.message,
  );

  const { data: auditRows } = await admin
    .from('audit_logs')
    .select('action')
    .eq('target_id', teamAClient.id);
  check(
    'blocking is recorded in the audit log',
    (auditRows ?? []).some((row) => row.action === 'client.blocked'),
  );
}

try {
  await main();
} catch (error) {
  failures.push('unexpected error');
  console.error(`\nUnexpected error: ${error?.stack ?? error}`);
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log('Failed checks:');
  failures.forEach((failure) => console.log(`  - ${failure}`));
  process.exitCode = 1;
}
