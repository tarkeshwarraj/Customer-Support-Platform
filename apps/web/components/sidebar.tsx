import type { ProfileRow } from '@cs/shared';
import Link from 'next/link';
import { signOut } from '@/app/login/actions';
import { RoleBadge } from '@/components/ui';

type NavLink = { href: string; label: string; adminOnly?: boolean };

const links: NavLink[] = [
  { href: '/inbox', label: 'Inbox' },
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/users', label: 'Users & teams' },
  { href: '/broadcast', label: 'Broadcast' },
  { href: '/settings', label: 'Settings', adminOnly: true },
  { href: '/audit', label: 'Audit log', adminOnly: true },
];

export function Sidebar({ profile }: { profile: ProfileRow }) {
  const visible = links.filter((link) => !link.adminOnly || profile.role === 'admin');

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="border-b border-gray-200 p-5">
        <p className="text-lg font-bold text-gray-900">Support Console</p>
        <p className="mt-1 truncate text-sm font-medium text-gray-700">
          {profile.full_name ?? profile.email}
        </p>
        <p className="truncate text-xs text-gray-500">{profile.email}</p>
        <div className="mt-2">
          <RoleBadge role={profile.role} />
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {visible.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-100"
          >
            {link.label}
          </Link>
        ))}
      </nav>

      <form action={signOut} className="border-t border-gray-200 p-3">
        <button
          type="submit"
          className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-red-600 transition hover:bg-red-50"
        >
          Sign out
        </button>
      </form>
    </aside>
  );
}
