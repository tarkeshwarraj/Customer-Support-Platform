import type { ReactNode } from 'react';
import { ClientShell } from '@/components/client-shell';
import { requireClientProfile } from '@/lib/auth';

// Per-user portal: never prerender this segment.
export const instant = false;

export default async function ClientLayout({ children }: { children: ReactNode }) {
  const profile = await requireClientProfile();

  return <ClientShell profile={profile}>{children}</ClientShell>;
}
