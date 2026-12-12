'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export async function saveSmtpSettings(formData: FormData) {
  const profile = await requireProfile();

  if (profile.role !== 'admin') {
    redirect('/settings?error=' + encodeURIComponent('Only admins can change SMTP settings'));
  }

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('settings')
    .select('value')
    .eq('key', 'smtp')
    .maybeSingle();

  const current = (existing?.value ?? {}) as Record<string, unknown>;
  const newPassword = String(formData.get('password') ?? '');

  const value = {
    host: String(formData.get('host') ?? '').trim(),
    port: Number(formData.get('port') ?? 587),
    username: String(formData.get('username') ?? '').trim(),
    from_email: String(formData.get('from_email') ?? '').trim(),
    secure: formData.get('secure') === 'on',
    // Kept when the field is left blank.
    password: newPassword || (current.password ?? ''),
  };

  const { error } = await supabase.from('settings').upsert({
    key: 'smtp',
    value,
    updated_by: profile.id,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    redirect('/settings?error=' + encodeURIComponent(error.message));
  }

  revalidatePath('/settings');
  redirect('/settings?success=' + encodeURIComponent('SMTP settings saved'));
}
