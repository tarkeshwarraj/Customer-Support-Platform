import type { Role } from './permissions';

export type ConversationStatus = 'open' | 'claimed' | 'pending' | 'closed';
export type MessageType = 'text' | 'image' | 'file' | 'system';
export type BroadcastAudience = 'all_clients' | 'team';

// Row shapes mirror the Postgres tables (snake_case) so they work directly
// with supabase-js results.

export interface ProfileRow {
  id: string;
  role: Role;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  manager_id: string | null;
  is_active: boolean;
  blocked_at: string | null;
  blocked_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationRow {
  id: string;
  client_id: string;
  manager_id: string | null;
  assigned_staff_id: string | null;
  status: ConversationStatus;
  last_message_at: string;
  created_at: string;
  closed_at: string | null;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  type: MessageType;
  body: string | null;
  attachment_url: string | null;
  created_at: string;
  read_at: string | null;
}

export interface PushTokenRow {
  id: string;
  user_id: string;
  expo_token: string;
  platform: 'ios' | 'android';
  updated_at: string;
}

export interface BroadcastRow {
  id: string;
  sender_id: string;
  title: string;
  body: string;
  audience: BroadcastAudience;
  created_at: string;
}

export interface BroadcastRecipientRow {
  broadcast_id: string;
  client_id: string;
  delivered_at: string | null;
  read_at: string | null;
}

export interface SettingsRow {
  key: string;
  value: Record<string, unknown>;
  updated_by: string | null;
  updated_at: string;
}

export interface AuditLogRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Client messenger
// ---------------------------------------------------------------------------
export type PeopleRelation = 'friend' | 'outgoing' | 'incoming' | 'none';

export interface PersonRow {
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  bio: string | null;
  relation: PeopleRelation;
  request_id: string | null;
  is_new: boolean;
}

export interface FriendRow {
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  thread_id: string | null;
  last_message_at: string | null;
}

export interface FriendRequestRow {
  request_id: string;
  direction: 'incoming' | 'outgoing';
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface DmThreadRow {
  thread_id: string;
  user_id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  last_message: string | null;
  last_message_at: string;
  unread_count: number;
}

export interface DmMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}
