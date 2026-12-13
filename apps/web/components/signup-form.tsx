'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorBanner } from '@/components/ui';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

type UsernameState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export function SignUpForm() {
  const router = useRouter();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const [check, setCheck] = useState<{
    handle: string;
    status: 'available' | 'taken' | 'error';
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handle = username.trim().toLowerCase();
  const looksValid = USERNAME_PATTERN.test(handle);

  // Derived, so typing never needs a synchronous state write.
  const usernameState: UsernameState = !handle
    ? 'idle'
    : !looksValid
      ? 'invalid'
      : check?.handle === handle
        ? check.status === 'error'
          ? 'idle'
          : check.status
        : 'checking';

  useEffect(() => {
    if (!handle || !USERNAME_PATTERN.test(handle)) return;

    let active = true;
    const timer = setTimeout(async () => {
      const supabase = getSupabaseBrowserClient();
      const { data, error: rpcError } = await supabase.rpc('is_username_available', {
        p_username: handle,
      });
      if (!active) return;
      setCheck({
        handle,
        status: rpcError ? 'error' : data ? 'available' : 'taken',
      });
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handle]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (handle && usernameState !== 'available') {
      setError('Choose an available username, or leave it empty.');
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            ...(handle ? { username: handle } : {}),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          },
        },
      });

      if (signUpError) {
        setError(signUpError.message);
        return;
      }

      if (!data.session) {
        setNotice('Account created. Check your email to confirm it, then sign in.');
        return;
      }

      // `/` sends the new client to their messenger.
      router.replace('/');
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-900">Create account</h1>
        <p className="mt-1 text-sm text-gray-500">
          Chat with support and with other clients - no app install needed.
        </p>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}

        {notice ? (
          <p className="mt-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {notice}
          </p>
        ) : null}

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="fullName" className="mb-1 block text-sm font-medium text-gray-700">
              Full name
            </label>
            <input
              id="fullName"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              required
              autoComplete="name"
              placeholder="Your name"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="username" className="mb-1 block text-sm font-medium text-gray-700">
              Username (optional)
            </label>
            <div className="flex items-center rounded-lg border border-gray-300 px-3 focus-within:border-blue-500">
              <span className="text-sm text-gray-500">@</span>
              <input
                id="username"
                value={username}
                onChange={(event) =>
                  setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                }
                autoCapitalize="none"
                autoCorrect="off"
                maxLength={20}
                placeholder="your_handle"
                className="w-full bg-transparent px-1 py-2 text-sm focus:outline-none"
              />
            </div>
            {usernameState === 'checking' ? (
              <p className="mt-1 text-xs text-gray-500">Checking availability...</p>
            ) : null}
            {usernameState === 'available' ? (
              <p className="mt-1 text-xs text-green-600">@{handle} is available</p>
            ) : null}
            {usernameState === 'taken' ? (
              <p className="mt-1 text-xs text-red-600">@{handle} is already taken</p>
            ) : null}
            {usernameState === 'invalid' ? (
              <p className="mt-1 text-xs text-red-600">Use 3-20 characters: a-z, 0-9 or _</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="phone" className="mb-1 block text-sm font-medium text-gray-700">
              Phone (optional)
            </label>
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
              placeholder="+91 90000 00000"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-gray-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={6}
              autoComplete="new-password"
              placeholder="At least 6 characters"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              !fullName.trim() ||
              !email.trim() ||
              password.length < 6 ||
              (handle.length > 0 && usernameState !== 'available')
            }
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-gray-500">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-blue-600 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
