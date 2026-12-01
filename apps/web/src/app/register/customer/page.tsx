'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError } from '@/lib/api-client';

export default function RegisterCustomerPage() {
  const { registerCustomer } = useAuth();
  const router = useRouter();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await registerCustomer({ fullName, email, password });
      router.push('/account');
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.details.join(' ')
          : 'Unable to complete registration. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <div className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-gallery-accent">
          Collector Account
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-gallery-ink">Register as a Collector</h1>
        <p className="mt-1 text-sm text-gallery-muted">
          Create your buyer account to curate personal galleries, place live bids, and track insured
          deliveries.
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
            <label htmlFor="fullName" className="block text-sm font-medium text-gallery-ink">
              Full Name
            </label>
            <input
              id="fullName"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Claire Dubois"
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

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
              placeholder="claire@collector.art"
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
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-gallery-ink">
              Confirm Password
            </label>
            <input
              id="confirmPassword"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gallery-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
          >
            {submitting ? 'Creating Collector Account...' : 'Create Collector Account'}
          </button>
        </form>

        <div className="mt-6 border-t border-gallery-border pt-4 text-center text-xs text-gallery-muted">
          Applying as an independent artist?{' '}
          <Link href="/register/artist" className="font-semibold text-gallery-accent underline">
            Artist Membership Onboarding
          </Link>
        </div>
      </div>
    </main>
  );
}
