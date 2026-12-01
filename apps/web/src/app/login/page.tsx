'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError } from '@/lib/api-client';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const session = await login({ email, password });
      if (session.user.role === UserRole.ARTIST) {
        router.push('/artist/onboarding');
      } else {
        router.push('/account');
      }
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.details.join(' ')
          : 'Sign in failed. Verify your credentials.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <div className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-gallery-accent">
          OAuth 2.0 &amp; JWT Access
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-gallery-ink">Sign In</h1>
        <p className="mt-1 text-sm text-gallery-muted">
          Sign in to your Collector, Artist, or Administrator account.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gallery-ink">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gallery-ink">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gallery-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
          >
            {submitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-4">
          <a
            href="/api/auth/oauth/google"
            className="flex w-full items-center justify-center rounded-lg border border-gallery-border bg-stone-50 px-4 py-2 text-sm font-medium text-gallery-ink hover:bg-stone-100"
          >
            Continue with Google OAuth 2.0
          </a>
        </div>

        <div className="mt-6 flex flex-col gap-2 border-t border-gallery-border pt-4 text-center text-xs text-gallery-muted">
          <span>
            New Collector?{' '}
            <Link href="/register/customer" className="font-semibold text-gallery-accent underline">
              Create Collector Account
            </Link>
          </span>
          <span>
            Independent Artist?{' '}
            <Link href="/register/artist" className="font-semibold text-gallery-accent underline">
              Apply for Artist Membership
            </Link>
          </span>
        </div>
      </div>
    </main>
  );
}
