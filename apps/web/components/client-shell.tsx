'use client';

import type { ProfileRow } from '@cs/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { signOut } from '@/app/login/actions';
import { Avatar } from '@/components/avatar';
import { ProfileProvider } from '@/components/profile-provider';

type NavItem = { href: string; label: string; match: string[] };

const navItems: NavItem[] = [
  { href: '/chats', label: 'Chats', match: ['/chats', '/chat', '/dm'] },
  { href: '/people', label: 'People', match: ['/people'] },
  { href: '/profile', label: 'Profile', match: ['/profile'] },
];

function isActive(pathname: string, item: NavItem): boolean {
  return item.match.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function ClientShell({
  profile,
  children,
}: {
  profile: ProfileRow;
  children: ReactNode;
}) {
  const pathname = usePathname();

  return (
    <ProfileProvider profile={profile}>
      <div className="flex min-h-dvh flex-col bg-gray-50">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-4 border-b border-gray-200 bg-white px-4 sm:px-6">
          <Link href="/chats" className="text-base font-bold text-gray-900">
            Support Messenger
          </Link>

          <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const active = isActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Avatar url={profile.avatar_url} name={profile.full_name} size={30} />
            <span className="hidden max-w-40 truncate text-sm font-medium text-gray-700 sm:block">
              {profile.full_name ?? profile.email}
            </span>
            <form action={signOut}>
              <button
                type="submit"
                className="rounded-lg px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50"
              >
                Sign out
              </button>
            </form>
          </div>
        </header>

        <main className="flex-1">{children}</main>
      </div>
    </ProfileProvider>
  );
}
