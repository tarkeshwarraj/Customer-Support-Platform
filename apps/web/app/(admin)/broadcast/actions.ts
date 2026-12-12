'use server';

import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export async function sendBroadcast(formData: FormData) {
  await requireProfile();

  const title = String(formData.get('title') ?? '').trim();
  const body = String(formData.get('body') ?? '').trim();

  if (!title || !body) {
    redirect('/broadcast?error=' + encodeURIComponent('Title and body are required'));
  }

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) redirect('/login');

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-broadcast`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ title, body }),
    },
  );

  if (!response.ok) {
    const result = await response.json().catch(() => null);
    redirect(
      '/broadcast?error=' + encodeURIComponent(result?.error ?? 'Broadcast failed'),
    );
  }

  const result = await response.json().catch(() => null);
  redirect(
    '/broadcast?success=' +
      encodeURIComponent(`Broadcast sent to ${result?.recipients ?? 'all'} clients`),
  );
}
