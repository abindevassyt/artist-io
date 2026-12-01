'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type {
  ArtistDashboardArtworkSummary,
  ArtistDashboardResponse,
  ArtistOfferInboxItem,
} from '@art-gallery/shared';
import { BidOfferStatus, PricingMode, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

export default function ArtistDashboardPage() {
  const { user, accessToken, isLoading } = useAuth();

  const [dashboard, setDashboard] = useState<ArtistDashboardResponse | null>(null);
  const [offerInbox, setOfferInbox] = useState<ArtistOfferInboxItem[]>([]);
  const [counterAmounts, setCounterAmounts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editPricingMode, setEditPricingMode] = useState<PricingMode>(PricingMode.FIXED);
  const [editDescription, setEditDescription] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!accessToken) return;
    try {
      const [data, inbox] = await Promise.all([
        apiRequest<ArtistDashboardResponse>('/api/artworks/dashboard/summary', {
          accessToken,
        }),
        apiRequest<ArtistOfferInboxItem[]>('/api/bidding/artist/inbox', {
          accessToken,
        }),
      ]);
      setDashboard(data);
      setOfferInbox(inbox);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load artist dashboard.',
      );
    }
  }, [accessToken]);

  useEffect(() => {
    if (user?.role === UserRole.ARTIST && accessToken) {
      void loadDashboard();
    }
  }, [user, accessToken, loadDashboard]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-gallery-muted">
        Loading Artist Dashboard...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12 text-center">
        <Link href="/login" className="rounded-lg bg-gallery-ink px-4 py-2 text-sm text-white">
          Sign In as Artist
        </Link>
      </main>
    );
  }

  if (user.role !== UserRole.ARTIST) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-red-700">
            HTTP 403 · Artist Role Required
          </p>
          <h1 className="mt-2 text-xl font-semibold text-red-900">Artist Dashboard Restricted</h1>
          <p className="mt-2 text-sm text-red-800">
            Your active role is <strong>{user.role}</strong>.
          </p>
        </div>
      </main>
    );
  }

  const startEdit = (art: ArtistDashboardArtworkSummary) => {
    setEditingId(art.artworkId);
    setEditTitle(art.title);
    setEditPrice(String(art.basePrice));
    setEditPricingMode(art.pricingMode);
    setEditDescription(art.description);
    setMessage(null);
    setError(null);
  };

  const saveQuickEdit = async (artworkId: string) => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/artworks/${artworkId}`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({
          title: editTitle.trim(),
          basePrice: Number(editPrice),
          pricingMode: editPricingMode,
          description: editDescription.trim(),
        }),
      });
      setEditingId(null);
      setMessage('Artwork listing updated and synchronized with discovery index.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Quick-edit failed.');
    }
  };

  const respondOffer = async (offerId: string, action: 'ACCEPT' | 'COUNTER' | 'DECLINE') => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/bidding/offers/${offerId}/respond`, {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          action,
          counterAmount: action === 'COUNTER' ? Number(counterAmounts[offerId] || 0) : undefined,
        }),
      });
      setMessage(`Offer ${action.toLowerCase()}ed.`);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Offer action failed.');
    }
  };

  const finalizeAuction = async (artworkId: string) => {
    if (!accessToken) return;
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/bidding/${artworkId}/finalize`, {
        method: 'POST',
        accessToken,
      });
      setMessage('Auction finalized.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Finalize failed.');
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-gallery-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-gold">
            Studio Metrics &amp; Inventory Controls
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">Artist Dashboard</h1>
        </div>
        <div className="flex gap-3">
          <Link
            href="/artist/upload"
            className="rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
          >
            + Upload New Artwork
          </Link>
          <Link
            href="/artist/onboarding"
            className="rounded-lg border border-gallery-border bg-white px-4 py-2 text-xs font-semibold text-gallery-ink"
          >
            KYC Status: {user.kycStatus}
          </Link>
        </div>
      </header>

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {dashboard && (
        <>
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-gallery-border bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-gallery-muted">Uploaded Works</p>
              <p className="mt-1 text-3xl font-semibold text-gallery-ink">{dashboard.totalWorks}</p>
            </div>
            <div className="rounded-xl border border-gallery-border bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-gallery-muted">Total Collector Views</p>
              <p className="mt-1 text-3xl font-semibold text-gallery-ink">{dashboard.totalViews}</p>
            </div>
            <div className="rounded-xl border border-gallery-border bg-white p-5 shadow-sm">
              <p className="text-xs font-medium text-gallery-muted">Saved in Collector Galleries</p>
              <p className="mt-1 text-3xl font-semibold text-gallery-ink">{dashboard.totalSaves}</p>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-gallery-ink">Your Artworks</h2>
            {dashboard.artworks.length === 0 ? (
              <div className="rounded-xl border border-gallery-border bg-white p-10 text-center text-sm text-gallery-muted">
                No artworks uploaded yet.
              </div>
            ) : (
              <div className="space-y-4">
                {dashboard.artworks.map((art) => (
                  <div
                    key={art.artworkId}
                    className="rounded-xl border border-gallery-border bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div className="h-16 w-20 overflow-hidden rounded bg-stone-100">
                          {art.media.thumbnailWebpUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={art.media.thumbnailWebpUrl}
                              alt={art.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[10px] text-gallery-muted">
                              {art.medium}
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-semibold text-gallery-ink">
                              {art.title}
                            </span>
                            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-gallery-ink">
                              {art.status}
                            </span>
                            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-gallery-accent">
                              {art.pricingMode}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-gallery-muted">
                            ${art.basePrice.toLocaleString()} {art.currency} · {art.viewCount} views
                            · {art.saveCount} gallery saves · {art.activeBidOfferCount} bids/offers
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {art.pricingMode === PricingMode.VARIABLE && (
                          <button
                            type="button"
                            onClick={() => void finalizeAuction(art.artworkId)}
                            className="rounded-lg border border-gallery-accent px-3 py-1.5 text-xs font-semibold text-gallery-accent hover:bg-blue-50"
                          >
                            Finalize Auction
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            editingId === art.artworkId ? setEditingId(null) : startEdit(art)
                          }
                          className="rounded-lg border border-gallery-border px-3.5 py-1.5 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
                        >
                          {editingId === art.artworkId ? 'Cancel' : 'Quick Edit'}
                        </button>
                      </div>
                    </div>

                    {editingId === art.artworkId && (
                      <div className="mt-4 grid gap-3 border-t border-gallery-border pt-4 sm:grid-cols-3">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          placeholder="Title"
                          className="rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          placeholder="Price"
                          className="rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
                        />
                        <select
                          value={editPricingMode}
                          onChange={(e) => setEditPricingMode(e.target.value as PricingMode)}
                          className="rounded-lg border border-gallery-border px-3 py-1.5 text-sm"
                        >
                          <option value={PricingMode.FIXED}>FIXED</option>
                          <option value={PricingMode.VARIABLE}>VARIABLE</option>
                        </select>
                        <textarea
                          rows={2}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          className="sm:col-span-2 rounded-lg border border-gallery-border px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void saveQuickEdit(art.artworkId)}
                          className="rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
                        >
                          Save Changes
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-gallery-ink">
              Incoming Collector Offers ({offerInbox.length})
            </h2>
            {offerInbox.length === 0 ? (
              <div className="rounded-xl border border-gallery-border bg-white p-6 text-sm text-gallery-muted">
                No collector offers received yet.
              </div>
            ) : (
              <div className="space-y-3">
                {offerInbox.map((item) => (
                  <div
                    key={item.offer.bidId}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gallery-border bg-white p-4 shadow-sm text-xs"
                  >
                    <div>
                      <p className="text-sm font-semibold text-gallery-ink">
                        {item.artworkTitle} — ${item.offer.amount.toLocaleString()} {item.currency}
                      </p>
                      <p className="text-gallery-muted">
                        From {item.offer.customerName} · Status: {item.offer.bidStatus}
                        {item.offer.message ? ` · "${item.offer.message}"` : ''}
                      </p>
                    </div>
                    {item.offer.bidStatus === BidOfferStatus.ACTIVE && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void respondOffer(item.offer.bidId, 'ACCEPT')}
                          className="rounded bg-emerald-700 px-3 py-1.5 font-semibold text-white"
                        >
                          Accept
                        </button>
                        <input
                          type="number"
                          placeholder="Counter $"
                          value={counterAmounts[item.offer.bidId] ?? ''}
                          onChange={(e) =>
                            setCounterAmounts((prev) => ({
                              ...prev,
                              [item.offer.bidId]: e.target.value,
                            }))
                          }
                          className="w-24 rounded border border-gallery-border px-2 py-1"
                        />
                        <button
                          type="button"
                          onClick={() => void respondOffer(item.offer.bidId, 'COUNTER')}
                          className="rounded border border-gallery-ink px-3 py-1.5 font-semibold"
                        >
                          Counter
                        </button>
                        <button
                          type="button"
                          onClick={() => void respondOffer(item.offer.bidId, 'DECLINE')}
                          className="rounded border border-red-200 px-3 py-1.5 font-semibold text-red-700"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
