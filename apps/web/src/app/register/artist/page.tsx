'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError } from '@/lib/api-client';

export default function RegisterArtistPage() {
  const { registerArtist } = useAuth();
  const router = useRouter();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [artistBio, setArtistBio] = useState('');
  const [portfolioUrls, setPortfolioUrls] = useState<string[]>(['']);
  const [payoutAccountId, setPayoutAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const updatePortfolioUrl = (index: number, value: string) => {
    setPortfolioUrls((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const addPortfolioRow = () => {
    if (portfolioUrls.length < 5) {
      setPortfolioUrls((prev) => [...prev, '']);
    }
  };

  const removePortfolioRow = (index: number) => {
    if (portfolioUrls.length > 1) {
      setPortfolioUrls((prev) => prev.filter((_, idx) => idx !== index));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanedUrls = portfolioUrls.map((u) => u.trim()).filter(Boolean);
    if (cleanedUrls.length === 0) {
      setError('Please provide at least one valid portfolio URL (https://...).');
      return;
    }
    if (artistBio.trim().length < 20) {
      setError('Artist biography must be at least 20 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await registerArtist({
        fullName,
        email,
        password,
        artistBio: artistBio.trim(),
        portfolioUrls: cleanedUrls,
        payoutAccountId: payoutAccountId.trim() || undefined,
      });
      router.push('/artist/onboarding');
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.details.join(' ')
          : 'Unable to submit artist membership application.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <div className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-gallery-gold">
          Artist Membership &amp; Onboarding
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-gallery-ink">
          Apply for Independent Artist Membership
        </h1>
        <p className="mt-1 text-sm text-gallery-muted">
          Submit your studio profile, portfolio references, and payout details. New artist accounts
          begin with KYC status <span className="font-semibold text-amber-700">PENDING</span> until
          curatorial &amp; payout verification is approved by an administrator.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fullName" className="block text-sm font-medium text-gallery-ink">
                Artist / Studio Name
              </label>
              <input
                id="fullName"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Elena Vance"
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gallery-ink">
                Studio Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="elena@studio.art"
                className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-gallery-ink">
              Account Password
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
            <div className="flex items-center justify-between">
              <label htmlFor="artistBio" className="block text-sm font-medium text-gallery-ink">
                Artist Biography &amp; Practice
              </label>
              <span className="text-xs text-gallery-muted">
                {artistBio.trim().length} / 2000 chars (min 20)
              </span>
            </div>
            <textarea
              id="artistBio"
              required
              rows={4}
              minLength={20}
              maxLength={2000}
              value={artistBio}
              onChange={(e) => setArtistBio(e.target.value)}
              placeholder="Describe your primary mediums, artistic influences, exhibition history, and studio location..."
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="block text-sm font-medium text-gallery-ink">
                Portfolio Links (1–5 URLs)
              </span>
              {portfolioUrls.length < 5 && (
                <button
                  type="button"
                  onClick={addPortfolioRow}
                  className="text-xs font-semibold text-gallery-accent hover:underline"
                >
                  + Add Link
                </button>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {portfolioUrls.map((url, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="url"
                    required={idx === 0}
                    value={url}
                    onChange={(e) => updatePortfolioUrl(idx, e.target.value)}
                    placeholder="https://portfolio.example.com/works"
                    className="w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
                  />
                  {portfolioUrls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removePortfolioRow(idx)}
                      className="rounded-lg border border-gallery-border px-3 text-xs text-gallery-muted hover:bg-stone-100"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="payoutAccountId" className="block text-sm font-medium text-gallery-ink">
              Payout Account Reference (Optional — Stripe Connect / Razorpay Route ID)
            </label>
            <input
              id="payoutAccountId"
              type="text"
              value={payoutAccountId}
              onChange={(e) => setPayoutAccountId(e.target.value)}
              placeholder="acct_1ExampleConnectId"
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
            <p className="mt-1 text-xs text-gallery-muted">
              Payouts remain held until an administrator marks your KYC status as APPROVED.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gallery-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
          >
            {submitting ? 'Submitting Membership Application...' : 'Submit Artist Application'}
          </button>
        </form>

        <div className="mt-6 border-t border-gallery-border pt-4 text-center text-xs text-gallery-muted">
          Looking to collect artworks instead?{' '}
          <Link href="/register/customer" className="font-semibold text-gallery-accent underline">
            Collector Sign Up
          </Link>
        </div>
      </div>
    </main>
  );
}
