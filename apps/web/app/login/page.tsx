import { redirect } from 'next/navigation';
import { ErrorBanner } from '@/components/ui';
import { getCurrentProfile } from '@/lib/auth';
import { signIn, signOut } from './actions';

export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (profile && profile.role !== 'client') redirect('/dashboard');

  const { error } = await searchParams;

  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-900">Support Admin</h1>
        <p className="mt-1 text-sm text-gray-500">Sign in with your staff account.</p>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}

        {profile?.role === 'client' ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-gray-600">
              You are signed in as a client. The admin console is for staff only - use the mobile
              app instead.
            </p>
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
        )}
      </div>
    </main>
  );
}
