'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const VALID_ROLES = ['client', 'staff', 'manager', 'admin'];

function fail(message: string): never {
  redirect('/users?error=' + encodeURIComponent(message));
}

function ok(message: string): never {
  redirect('/users?success=' + encodeURIComponent(message));
}

/** Admin (any role) or manager (staff only, forced into their team). */
export async function createStaffAccount(formData: FormData) {
  const actor = await requireProfile();

  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const fullName = String(formData.get('full_name') ?? '').trim();
  const requestedRole = String(formData.get('role') ?? 'staff');
  const requestedManagerId = String(formData.get('manager_id') ?? '');

  if (!email || !fullName || password.length < 6) {
    fail('Name, email and a password of at least 6 characters are required');
  }

  // Managers can only create staff inside their own team; admins choose.
  const role = actor.role === 'admin' && requestedRole === 'manager' ? 'manager' : 'staff';
  const managerId =
    role === 'manager' ? null : actor.role === 'manager' ? actor.id : requestedManagerId || null;

  if (role === 'staff' && !managerId) fail('Choose a manager for the staff account');

  const admin = createAdminClient();
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (error || !created.user) fail(error?.message ?? 'Could not create the account');

  const { error: profileError } = await admin
    .from('profiles')
    .update({ role, manager_id: managerId, full_name: fullName })
    .eq('id', created.user.id);

  if (profileError) fail(profileError.message);

  revalidatePath('/users');
  ok(`Created ${email}`);
}

export async function changeRole(formData: FormData) {
  const actor = await requireProfile();
  if (actor.role !== 'admin') fail('Only admins can change roles');

  const id = String(formData.get('id') ?? '');
  const role = String(formData.get('role') ?? '');

  if (!id || !VALID_ROLES.includes(role)) fail('Invalid role change');

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({ role, ...(role === 'manager' ? { manager_id: null } : {}) })
    .eq('id', id);

  if (error) fail(error.message);

  revalidatePath('/users');
  ok('Role updated');
}

export async function reassignClient(formData: FormData) {
  const actor = await requireProfile();
  if (actor.role !== 'admin') fail('Only admins can reassign clients to another manager');

  const id = String(formData.get('id') ?? '');
  const managerId = String(formData.get('manager_id') ?? '');
  if (!id || !managerId) fail('Missing client or manager');

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({ manager_id: managerId })
    .eq('id', id)
    .eq('role', 'client');

  if (error) fail(error.message);

  revalidatePath('/users');
  ok('Client reassigned');
}

export async function toggleBlock(formData: FormData) {
  const actor = await requireProfile();
  const id = String(formData.get('id') ?? '');
  const block = formData.get('block') === 'true';

  if (!id) fail('Missing user');

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({
      blocked_at: block ? new Date().toISOString() : null,
      blocked_by: block ? actor.id : null,
    })
    .eq('id', id)
    .eq('role', 'client');

  if (error) fail(error.message);

  revalidatePath('/users');
  ok(block ? 'Client blocked' : 'Client unblocked');
}
