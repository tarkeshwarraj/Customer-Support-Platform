import type { ReactNode } from 'react';
import { ProfileProvider } from '@/components/profile-provider';
import { Sidebar } from '@/components/sidebar';
import { requireStaffProfile } from '@/lib/auth';

// Per-user console: never prerender this segment.
export const instant = false;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const profile = await requireStaffProfile();

  return (
    <ProfileProvider profile={profile}>
      <div className="flex min-h-full flex-1 bg-gray-50">
        <Sidebar profile={profile} />
        <main className="min-w-0 flex-1 overflow-x-auto p-6 lg:p-8">{children}</main>
      </div>
    </ProfileProvider>
  );
}
