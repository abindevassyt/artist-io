'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { KycStatus, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError } from '@/lib/api-client';

export default function ArtistOnboardingPage() {
  const { user, isLoading, updateArtistOnboarding } = useAuth();

  const [artistBio, setArtistBio] = useState('');
  const [portfolioUrls, setPortfolioUrls] = useState<string[]>(['']);
  const [payoutAccountId, setPayoutAccountId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setArtistBio(user.artistBio ?? '');
      setPortfolioUrls(user.portfolioUrls.length > 0 ? user.portfolioUrls : ['']);
      setPayoutAccountId(user.payoutAccountId ?? '');
    }
  }, [user]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-12 text-sm text-gallery-muted">
        Loading artist studio profile...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-gallery-border bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-gallery-ink">Authentication Required</h1>
          <p className="mt-2 text-sm text-gallery-muted">
            Please sign in with an Artist account to manage membership onboarding.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-sm font-medium text-white"
          >
            Go to Sign In
          </Link>
        </div>
      </main>
    );
  }

  if (user.role !== UserRole.ARTIST) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
            HTTP 403 · Role Restricted
          </p>
          <h1 className="mt-2 text-xl font-semibold text-red-900">Artist Role Required</h1>
          <p className="mt-2 text-sm text-red-800">
            Your current role is <strong>{user.role}</strong>. Artist onboarding is restricted to{' '}
            <code>ARTIST</code> accounts.
          </p>
          <Link
            href="/account"
            className="mt-4 inline-block rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-900"
          >
            Return to Account Console
          </Link>
        </div>
      </main>
    );
  }

  const kycBadgeClass =
    user.kycStatus === KycStatus.APPROVED
      ? 'bg-emerald-100 text-emerald-800'
      : user.kycStatus === KycStatus.REJECTED
        ? 'bg-red-100 text-red-800'
        : 'bg-amber-100 text-amber-800';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);

    try {
      const cleanedUrls = portfolioUrls.map((u) => u.trim()).filter(Boolean);
      await updateArtistOnboarding({
        artistBio: artistBio.trim(),
        portfolioUrls: cleanedUrls,
        payoutAccountId: payoutAccountId.trim(),
      });
      setMessage('Artist onboarding profile updated. KYC remains under admin governance.');
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.details.join(' ')
          : 'Failed to update artist onboarding details.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <div className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gallery-border pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-gallery-gold">
              Artist Studio &amp; Payout Verification
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-gallery-ink">{user.fullName}</h1>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${kycBadgeClass}`}>
            Payout KYC: {user.kycStatus}
          </span>
        </div>

        <p className="mt-4 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-gallery-muted">
          {user.kycStatus === KycStatus.APPROVED
            ? 'Your artist membership and payout account are approved for marketplace settlements.'
            : 'Your application is currently pending admin approval. You can refine your biography, portfolio links, and payout account reference below.'}
        </p>

        {message && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSave(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="artistBio" className="block text-sm font-medium text-gallery-ink">
              Biography
            </label>
            <textarea
              id="artistBio"
              rows={4}
              required
              minLength={20}
              value={artistBio}
              onChange={(e) => setArtistBio(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="block text-sm font-medium text-gallery-ink">Portfolio Links</span>
              {portfolioUrls.length < 5 && (
                <button
                  type="button"
                  onClick={() => setPortfolioUrls((prev) => [...prev, ''])}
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
                    onChange={(e) =>
                      setPortfolioUrls((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item)),
                      )
                    }
                    className="w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
                  />
                  {portfolioUrls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPortfolioUrls((prev) => prev.filter((_, i) => i !== idx))}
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
              Payout Account ID (Stripe Connect / Razorpay Route)
            </label>
            <input
              id="payoutAccountId"
              type="text"
              value={payoutAccountId}
              onChange={(e) => setPayoutAccountId(e.target.value)}
              placeholder="acct_..."
              className="mt-1 w-full rounded-lg border border-gallery-border px-3 py-2 text-sm focus:border-gallery-accent focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-gallery-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
          >
            {saving ? 'Saving Onboarding Details...' : 'Save Onboarding Details'}
          </button>
        </form>
      </div>
    </main>
  );
}
