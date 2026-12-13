import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ErrorBanner } from '@/components/ui';
import { getCurrentProfile, homeForRole } from '@/lib/auth';
import { signIn, signOut } from './actions';

export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (profile && !profile.blocked_at) redirect(homeForRole(profile.role));

  const { error } = await searchParams;

  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-900">
          {profile?.role === 'client' ? 'Support Messenger' : 'Support Console'}
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          {profile?.role === 'client'
            ? 'Your account is blocked. Contact support to restore access.'
            : 'Sign in to message support, reply to clients, or manage your team.'}
        </p>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}

        {profile?.blocked_at ? (
          <div className="mt-6">
            <form action={signOut}>
              <button
                type="submit"
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Sign out
              </button>
            </form>
          </div>
        ) : (
          <>
            <form action={signIn} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
                  Email
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label htmlFor="password" className="mb-1 block text-sm font-medium text-gray-700">
                  Password
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  placeholder="Your password"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Sign in
              </button>
            </form>

            <p className="mt-5 text-center text-sm text-gray-500">
              New here?{' '}
              <Link href="/signup" className="font-semibold text-blue-600 hover:underline">
                Create an account
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
