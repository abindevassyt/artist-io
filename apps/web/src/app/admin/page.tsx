'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  AdminArtistQueueItem,
  AdminArtworkQueueItem,
  AdminCategoryNode,
  AdminCommissionConfigResponse,
  AdminDisputeResponse,
  EscrowOverrideAction,
  PaymentLedgerEntryResponse,
} from '@art-gallery/shared';
import {
  ArtworkStatus,
  DisputeStatus,
  KycStatus,
  TaxonomyAxis,
  UserRole,
} from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest, downloadAuthorizedFile } from '@/lib/api-client';

type AdminTab = 'moderation' | 'taxonomy' | 'ledger' | 'disputes';

export default function AdminPortalPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('moderation');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Workspace 1: Moderation
  const [artists, setArtists] = useState<AdminArtistQueueItem[]>([]);
  const [artworks, setArtworks] = useState<AdminArtworkQueueItem[]>([]);

  // Workspace 2: Taxonomy
  const [categories, setCategories] = useState<AdminCategoryNode[]>([]);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catAxis, setCatAxis] = useState<TaxonomyAxis>(TaxonomyAxis.MOVEMENT);
  const [catParentId, setCatParentId] = useState('');
  const [catCommission, setCatCommission] = useState('');

  // Workspace 3: Commission & Ledger
  const [commissionConfig, setCommissionConfig] = useState<AdminCommissionConfigResponse | null>(
    null,
  );
  const [globalCommissionInput, setGlobalCommissionInput] = useState('15');
  const [gatewayFeeInput, setGatewayFeeInput] = useState('3');
  const [ledger, setLedger] = useState<PaymentLedgerEntryResponse[]>([]);

  // Workspace 4: Disputes
  const [disputes, setDisputes] = useState<AdminDisputeResponse[]>([]);
  const [resolutionNotesMap, setResolutionNotesMap] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    if (!accessToken || user?.role !== UserRole.ADMIN) return;
    setError(null);
    try {
      const [artistRows, artworkRows, categoryRows, configRes, ledgerRows, disputeRows] =
        await Promise.all([
          apiRequest<AdminArtistQueueItem[]>('/api/admin/artists/queue', { accessToken }),
          apiRequest<AdminArtworkQueueItem[]>('/api/admin/artworks/queue', { accessToken }),
          apiRequest<AdminCategoryNode[]>('/api/admin/categories', { accessToken }),
          apiRequest<AdminCommissionConfigResponse>('/api/admin/commission-config', {
            accessToken,
          }),
          apiRequest<PaymentLedgerEntryResponse[]>('/api/admin/ledger', { accessToken }),
          apiRequest<AdminDisputeResponse[]>('/api/admin/disputes', { accessToken }),
        ]);

      setArtists(artistRows);
      setArtworks(artworkRows);
      setCategories(categoryRows);
      setCommissionConfig(configRes);
      setGlobalCommissionInput(String(configRes.defaultCommissionPercent));
      setGatewayFeeInput(String(configRes.estimatedGatewayFeePercent));
      setLedger(ledgerRows);
      setDisputes(disputeRows);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load admin portal.',
      );
    }
  }, [accessToken, user?.role]);

  useEffect(() => {
    if (user?.role === UserRole.ADMIN && accessToken) {
      void loadAll();
    }
  }, [user, accessToken, loadAll]);

  const handleKycDecision = async (userId: string, kycStatus: KycStatus) => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/artists/${userId}/kyc`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({ kycStatus }),
      });
      setNotice(`Artist KYC updated to ${kycStatus}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'KYC update failed.');
    }
  };

  const handleArtworkModeration = async (artworkId: string, status: ArtworkStatus) => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/artworks/${artworkId}/moderation`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({ status }),
      });
      setNotice(`Artwork moderation status updated to ${status}.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Artwork moderation failed.',
      );
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          name: catName,
          slug: catSlug,
          taxonomyAxis: catAxis,
          ...(catParentId ? { parentId: catParentId } : {}),
          ...(catCommission.trim() !== '' ? { commissionRatePercent: Number(catCommission) } : {}),
        }),
      });
      setCatName('');
      setCatSlug('');
      setCatParentId('');
      setCatCommission('');
      setNotice('Scientific category created.');
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Category creation failed.',
      );
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/categories/${categoryId}`, {
        method: 'DELETE',
        accessToken,
      });
      setNotice('Category deleted.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Delete failed.');
    }
  };

  const handleUpdateGlobalCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/commission-config', {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({
          defaultCommissionPercent: Number(globalCommissionInput),
          estimatedGatewayFeePercent: Number(gatewayFeeInput),
        }),
      });
      setNotice('Global platform commission updated for all new orders.');
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Commission update failed.',
      );
    }
  };

  const handleExportCsv = async () => {
    if (!accessToken) return;
    setError(null);
    try {
      await downloadAuthorizedFile(
        '/api/admin/ledger/export.csv',
        accessToken,
        'atelier-ledger-export.csv',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const handleResolveDispute = async (
    disputeId: string,
    status: DisputeStatus,
    escrowAction: EscrowOverrideAction,
  ) => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    const notes =
      resolutionNotesMap[disputeId]?.trim() ||
      `Resolved by Admin (${escrowAction.replace('_', ' ').toLowerCase()}).`;
    try {
      await apiRequest(`/api/admin/disputes/${disputeId}/resolve`, {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ status, resolutionNotes: notes, escrowAction }),
      });
      setNotice(`Dispute resolved with ${escrowAction}.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Dispute resolution failed.',
      );
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-gallery-muted">
        Loading admin console...
      </main>
    );
  }

  if (!user || user.role !== UserRole.ADMIN) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12 text-center">
        <p className="text-sm text-gallery-muted">Administrator access required.</p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-sm text-white"
        >
          Sign In
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      <header className="border-b border-gallery-border pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
          Platform Governance
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">
          Administration &amp; Moderation Portal
        </h1>
      </header>

      <nav className="flex flex-wrap gap-2 border-b border-gallery-border pb-3 text-xs font-semibold">
        {(
          [
            ['moderation', '1. Artist KYC & Moderation'],
            ['taxonomy', '2. Scientific Taxonomy'],
            ['ledger', '3. Commission & Ledger'],
            ['disputes', '4. Dispute Console'],
          ] as Array<[AdminTab, string]>
        ).map(([tabId, label]) => (
          <button
            key={tabId}
            type="button"
            onClick={() => setActiveTab(tabId)}
            className={`rounded-lg px-4 py-2 transition ${
              activeTab === tabId
                ? 'bg-gallery-ink text-white'
                : 'bg-stone-100 text-gallery-ink hover:bg-stone-200'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Workspace 1: Artist KYC & Artwork Originality Queue */}
      {activeTab === 'moderation' && (
        <div className="space-y-8">
          <section className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold text-gallery-ink">Artist KYC Queue</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-stone-50 text-left uppercase text-gallery-muted">
                  <tr>
                    <th className="px-3 py-2">Artist</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">KYC Status</th>
                    <th className="px-3 py-2">Works</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {artists.map((artist) => (
                    <tr key={artist.userId}>
                      <td className="px-3 py-2.5 font-medium text-gallery-ink">
                        {artist.fullName}
                      </td>
                      <td className="px-3 py-2.5 text-gallery-muted">{artist.email}</td>
                      <td className="px-3 py-2.5 font-semibold">{artist.kycStatus}</td>
                      <td className="px-3 py-2.5">{artist.artworkCount}</td>
                      <td className="px-3 py-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleKycDecision(artist.userId, KycStatus.APPROVED)}
                          className="rounded bg-emerald-700 px-2.5 py-1 text-white hover:bg-emerald-800"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleKycDecision(artist.userId, KycStatus.REJECTED)}
                          className="rounded border border-red-200 px-2.5 py-1 text-red-700 hover:bg-red-50"
                        >
                          Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold text-gallery-ink">
              Artwork Originality Moderation Queue
            </h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-stone-50 text-left uppercase text-gallery-muted">
                  <tr>
                    <th className="px-3 py-2">Artwork</th>
                    <th className="px-3 py-2">Artist</th>
                    <th className="px-3 py-2">Medium</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {artworks.map((aw) => (
                    <tr key={aw.artworkId}>
                      <td className="px-3 py-2.5 font-medium text-gallery-ink">{aw.title}</td>
                      <td className="px-3 py-2.5 text-gallery-muted">{aw.artistName}</td>
                      <td className="px-3 py-2.5">{aw.medium}</td>
                      <td className="px-3 py-2.5 font-semibold">{aw.status}</td>
                      <td className="px-3 py-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleArtworkModeration(aw.artworkId, ArtworkStatus.AVAILABLE)
                          }
                          className="rounded bg-emerald-700 px-2.5 py-1 text-white hover:bg-emerald-800"
                        >
                          Publish
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleArtworkModeration(aw.artworkId, ArtworkStatus.ARCHIVED)
                          }
                          className="rounded border border-stone-300 px-2.5 py-1 text-gallery-ink hover:bg-stone-50"
                        >
                          Archive
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Workspace 2: Scientific Category Taxonomy Editor */}
      {activeTab === 'taxonomy' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleCreateCategory(e)}
            className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4"
          >
            <h2 className="text-lg font-semibold text-gallery-ink">Add Scientific Category</h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
              <input
                required
                placeholder="Name (e.g. Cubism)"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="rounded-lg border border-gallery-border px-3 py-2"
              />
              <input
                required
                placeholder="Slug (e.g. cubism)"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                className="rounded-lg border border-gallery-border px-3 py-2"
              />
              <select
                value={catAxis}
                onChange={(e) => setCatAxis(e.target.value as TaxonomyAxis)}
                className="rounded-lg border border-gallery-border px-3 py-2"
              >
                <option value={TaxonomyAxis.MOVEMENT}>MOVEMENT</option>
                <option value={TaxonomyAxis.MEDIUM}>MEDIUM</option>
                <option value={TaxonomyAxis.SUBJECT}>SUBJECT</option>
              </select>
              <select
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
                className="rounded-lg border border-gallery-border px-3 py-2"
              >
                <option value="">Root (No Parent)</option>
                {categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.taxonomyAxis}: {c.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="Fee % override (opt)"
                value={catCommission}
                onChange={(e) => setCatCommission(e.target.value)}
                className="rounded-lg border border-gallery-border px-3 py-2"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              Create Category
            </button>
          </form>

          <section className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-gallery-ink mb-4">
              Taxonomy Tree ({categories.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-stone-50 text-left uppercase text-gallery-muted">
                  <tr>
                    <th className="px-3 py-2">Axis</th>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Slug</th>
                    <th className="px-3 py-2">Fee Override</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {categories.map((c) => (
                    <tr key={c.categoryId}>
                      <td className="px-3 py-2 font-semibold">{c.taxonomyAxis}</td>
                      <td className="px-3 py-2">{c.name}</td>
                      <td className="px-3 py-2 font-mono text-gallery-muted">{c.slug}</td>
                      <td className="px-3 py-2">
                        {c.commissionRatePercent !== null
                          ? `${c.commissionRatePercent}%`
                          : 'Global Default'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => void handleDeleteCategory(c.categoryId)}
                          className="rounded border border-red-200 px-2 py-0.5 text-red-700 hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Workspace 3: Commission & Running-Fund Ledger */}
      {activeTab === 'ledger' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleUpdateGlobalCommission(e)}
            className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-gallery-ink">
                  Running-Fund Commission Rate
                </h2>
                <p className="text-xs text-gallery-muted">
                  Current default: {commissionConfig?.defaultCommissionPercent ?? 15}% platform fee
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleExportCsv()}
                className="rounded-lg border border-gallery-ink px-4 py-2 text-xs font-semibold text-gallery-ink hover:bg-stone-50"
              >
                Export Ledger CSV
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-4 text-xs">
              <label className="space-y-1">
                <span className="block font-medium text-gallery-muted">
                  Default Platform Commission (%)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={globalCommissionInput}
                  onChange={(e) => setGlobalCommissionInput(e.target.value)}
                  className="rounded-lg border border-gallery-border px-3 py-2"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-medium text-gallery-muted">
                  Estimated Gateway Fee (%)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="15"
                  value={gatewayFeeInput}
                  onChange={(e) => setGatewayFeeInput(e.target.value)}
                  className="rounded-lg border border-gallery-border px-3 py-2"
                />
              </label>
              <button
                type="submit"
                className="rounded-lg bg-gallery-ink px-4 py-2 font-semibold text-white hover:opacity-90"
              >
                Save Rates
              </button>
            </div>
          </form>

          <section className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-gallery-ink mb-4">
              Platform Financial Ledger ({ledger.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-stone-50 text-left uppercase text-gallery-muted">
                  <tr>
                    <th className="px-3 py-2">Order</th>
                    <th className="px-3 py-2">Artwork</th>
                    <th className="px-3 py-2">Gross</th>
                    <th className="px-3 py-2">Rate %</th>
                    <th className="px-3 py-2">Platform Fee</th>
                    <th className="px-3 py-2">Artist Net</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {ledger.map((row) => (
                    <tr key={row.paymentId}>
                      <td className="px-3 py-2 font-mono">{row.orderNumber}</td>
                      <td className="px-3 py-2">{row.artworkTitle ?? '—'}</td>
                      <td className="px-3 py-2">${row.grossAmount.toFixed(2)}</td>
                      <td className="px-3 py-2">{row.commissionRatePercent}%</td>
                      <td className="px-3 py-2 font-medium">${row.platformFee.toFixed(2)}</td>
                      <td className="px-3 py-2 text-emerald-700 font-semibold">
                        ${row.artistNet.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 font-semibold">{row.paymentStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Workspace 4: Dispute Resolution Console */}
      {activeTab === 'disputes' && (
        <section className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-semibold text-gallery-ink">
            Transit Damage &amp; Escrow Dispute Console
          </h2>
          {disputes.length === 0 ? (
            <p className="text-sm text-gallery-muted">No open or historical disputes.</p>
          ) : (
            <div className="space-y-4">
              {disputes.map((d) => (
                <article
                  key={d.disputeId}
                  className="rounded-lg border border-gallery-border p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-sm text-gallery-ink">
                        Order {d.orderNumber} · {d.reason}
                      </strong>
                      <p className="text-gallery-muted">Opened by {d.openedByName}</p>
                    </div>
                    <span className="rounded-full bg-stone-100 px-3 py-1 font-semibold">
                      {d.status}
                    </span>
                  </div>
                  <p className="text-gallery-ink">{d.description}</p>
                  {d.resolutionNotes && (
                    <p className="rounded bg-stone-50 p-2 text-gallery-muted">
                      Resolution: {d.resolutionNotes}
                    </p>
                  )}
                  {(d.status === DisputeStatus.OPEN ||
                    d.status === DisputeStatus.UNDER_INVESTIGATION) && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100">
                      <input
                        placeholder="Resolution notes..."
                        value={resolutionNotesMap[d.disputeId] ?? ''}
                        onChange={(e) =>
                          setResolutionNotesMap((prev) => ({
                            ...prev,
                            [d.disputeId]: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-[200px] rounded border border-gallery-border px-3 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void handleResolveDispute(
                            d.disputeId,
                            DisputeStatus.RESOLVED_RELEASE,
                            'RELEASE_ESCROW',
                          )
                        }
                        className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800"
                      >
                        Release Escrow
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleResolveDispute(
                            d.disputeId,
                            DisputeStatus.RESOLVED_REFUND,
                            'REFUND_BUYER',
                          )
                        }
                        className="rounded border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50"
                      >
                        Refund Buyer
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
