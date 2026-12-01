'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

interface ScopeProbeResult {
  endpoint: string;
  status: number;
  body: string;
}

export default function AccountPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [probeResult, setProbeResult] = useState<ScopeProbeResult | null>(null);

  const testRoleEndpoint = async (endpoint: string) => {
    try {
      const data = await apiRequest<Record<string, unknown>>(endpoint, {
        method: 'GET',
        accessToken,
      });
      setProbeResult({ endpoint, status: 200, body: JSON.stringify(data) });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setProbeResult({ endpoint, status: err.status, body: err.details.join(' ') });
      } else {
        setProbeResult({ endpoint, status: 500, body: 'Network error' });
      }
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12 text-sm text-gallery-muted">
        Restoring session...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-gallery-border bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-gallery-ink">Not Signed In</h1>
          <p className="mt-2 text-sm text-gallery-muted">
            Sign in or register as a Collector or Artist to inspect your role-scoped JWT session.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-gallery-ink px-4 py-2 text-sm font-medium text-white"
            >
              Sign In
            </Link>
            <Link
              href="/register/customer"
              className="rounded-lg border border-gallery-border px-4 py-2 text-sm font-medium text-gallery-ink"
            >
              Collector Sign Up
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <section className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-gallery-accent">
              Authenticated Session
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-gallery-ink">{user.fullName}</h1>
            <p className="text-sm text-gallery-muted">{user.email}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-gallery-ink px-3 py-1 text-xs font-semibold text-white">
              Role: {user.role}
            </span>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
              KYC: {user.kycStatus}
            </span>
          </div>
        </div>

        {user.role === UserRole.CUSTOMER && (
          <div className="mt-5 flex flex-wrap gap-4 border-t border-gallery-border pt-4 text-sm">
            <Link
              href="/my-gallery"
              className="text-xs font-semibold text-gallery-accent underline"
            >
              Open My Gallery
            </Link>
            <Link href="/cart" className="text-xs font-semibold text-gallery-accent underline">
              Shopping Cart
            </Link>
            <Link href="/orders" className="text-xs font-semibold text-gallery-accent underline">
              Order History
            </Link>
          </div>
        )}

        {user.role === UserRole.ARTIST && (
          <div className="mt-5 border-t border-gallery-border pt-4 text-sm">
            <p className="font-medium text-gallery-ink">Artist Membership Summary</p>
            <p className="mt-1 text-gallery-muted">{user.artistBio}</p>
            <div className="mt-3 flex flex-wrap gap-4">
              <Link
                href="/artist/dashboard"
                className="text-xs font-semibold text-gallery-accent underline"
              >
                Artist Dashboard
              </Link>
              <Link
                href="/artist/upload"
                className="text-xs font-semibold text-gallery-accent underline"
              >
                Upload New Artwork
              </Link>
              <Link
                href="/artist/onboarding"
                className="text-xs font-semibold text-gallery-accent underline"
              >
                Manage Artist Onboarding &amp; Payout KYC
              </Link>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-gallery-border bg-white p-8 shadow-sm">
        <h2 className="text-lg font-semibold text-gallery-ink">
          Role-Based Access Control (RBAC) Verification
        </h2>
        <p className="mt-1 text-sm text-gallery-muted">
          Test role-scoped API routes with your active JWT. Routes outside your role return HTTP 403
          Forbidden.
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void testRoleEndpoint('/api/auth/scope/customer')}
            className="rounded-lg border border-gallery-border px-3.5 py-2 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
          >
            Probe CUSTOMER Route
          </button>
          <button
            type="button"
            onClick={() => void testRoleEndpoint('/api/auth/scope/artist')}
            className="rounded-lg border border-gallery-border px-3.5 py-2 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
          >
            Probe ARTIST Route
          </button>
          <button
            type="button"
            onClick={() => void testRoleEndpoint('/api/auth/scope/admin')}
            className="rounded-lg border border-gallery-border px-3.5 py-2 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
          >
            Probe ADMIN Route
          </button>
        </div>

        {probeResult && (
          <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-4 text-xs">
            <p className="font-semibold text-gallery-ink">
              GET {probeResult.endpoint} → HTTP {probeResult.status}
            </p>
            <pre className="mt-1 overflow-x-auto text-gallery-muted">{probeResult.body}</pre>
          </div>
        )}
      </section>
    </main>
  );
}
