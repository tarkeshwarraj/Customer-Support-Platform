import type { ReactNode } from 'react';
import { Sidebar } from '@/components/sidebar';
import { requireProfile } from '@/lib/auth';

// Per-user console: never prerender this segment.
export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const profile = await requireProfile();

  return (
    <div className="flex min-h-full flex-1 bg-gray-50">
      <Sidebar profile={profile} />
      <main className="flex-1 overflow-x-auto p-6 lg:p-8">{children}</main>
    </div>
  );
}
