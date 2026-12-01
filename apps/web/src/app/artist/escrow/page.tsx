'use client';

/**
 * /artist/escrow/page.tsx
 *
 * Artist Escrow Ledger — ARTIST role only.
 * - Fetches GET /api/payments/artist/ledger
 * - Displays a table of payment entries: order number, artwork, gross, fees, artist net, status, paidAt
 * - Shows KPI summary cards: ESCROW_HELD, PAID (released), RELEASED totals
 */

import { useEffect, useState } from 'react';

interface LedgerEntry {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  artworkTitle: string | null;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
  commissionRatePercent: number;
  currency: string;
  paymentStatus: string;
  orderStatus: string;
  escrowReleasedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PENDING: 'bg-yellow-100 text-yellow-700 border-yellow-200',
    ESCROW_HELD: 'bg-blue-100 text-blue-700 border-blue-200',
    PAID: 'bg-green-100 text-green-700 border-green-200',
    RELEASED: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    FAILED: 'bg-red-100 text-red-700 border-red-200',
    REFUNDED: 'bg-stone-100 text-stone-600 border-stone-200',
  };
  const cls = styles[status] ?? 'bg-stone-100 text-stone-600 border-stone-200';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls}`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}

function KpiCard({
  label,
  amount,
  currency,
  color,
}: {
  label: string;
  amount: number;
  currency: string;
  color: string;
}) {
  return (
    <div className={`rounded-2xl border p-5 ${color}`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-70 mb-1">{label}</p>
      <p className="text-2xl font-bold">
        {amount.toLocaleString('en-US', { style: 'currency', currency: currency || 'USD' })}
      </p>
    </div>
  );
}

export default function ArtistEscrowPage() {
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchLedger = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/payments/artist/ledger', { credentials: 'include' });
        if (!res.ok) {
          const msg =
            ((await res.json()) as { message?: string }).message ?? 'Failed to load ledger.';
          throw new Error(msg);
        }
        const data = (await res.json()) as LedgerEntry[];
        setLedger(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
      } finally {
        setLoading(false);
      }
    };

    void fetchLedger();
  }, []);

  /* ---- KPI aggregations ---- */
  const currency = ledger[0]?.currency ?? 'USD';

  const totals = ledger.reduce(
    (acc, entry) => {
      if (entry.paymentStatus === 'ESCROW_HELD') acc.escrowHeld += entry.artistNet;
      if (entry.paymentStatus === 'PAID') acc.paid += entry.artistNet;
      if (entry.paymentStatus === 'RELEASED') acc.released += entry.artistNet;
      return acc;
    },
    { escrowHeld: 0, paid: 0, released: 0 },
  );

  /* ---- Render ---- */
  return (
    <main className="min-h-screen bg-stone-50 py-10 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Page header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-stone-800">Escrow Ledger</h1>
          <p className="text-stone-500 text-sm mt-1">
            Your earnings from artwork sales — held in escrow until shipping confirmation.
          </p>
        </div>

        {/* KPI cards */}
        {!loading && !error && ledger.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            <KpiCard
              label="In Escrow"
              amount={totals.escrowHeld}
              currency={currency}
              color="bg-blue-50 border-blue-200 text-blue-800"
            />
            <KpiCard
              label="Paid Out"
              amount={totals.paid}
              currency={currency}
              color="bg-green-50 border-green-200 text-green-800"
            />
            <KpiCard
              label="Released"
              amount={totals.released}
              currency={currency}
              color="bg-emerald-50 border-emerald-200 text-emerald-800"
            />
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="text-center py-16 text-stone-400 animate-pulse">
            Loading escrow ledger…
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-6 text-red-700 text-sm">
            {error}
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && ledger.length === 0 && (
          <div className="text-center py-16 text-stone-400">
            <div className="text-5xl mb-4">🎨</div>
            <p className="text-lg font-medium text-stone-500">No payments yet.</p>
            <p className="text-sm text-stone-400 mt-1">
              Completed sales will appear here once buyers check out.
            </p>
          </div>
        )}

        {/* Ledger table */}
        {!loading && !error && ledger.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-stone-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-stone-50 border-b border-stone-100">
                  <tr>
                    {[
                      'Order',
                      'Artwork',
                      'Gross',
                      'Platform Fee',
                      'Gateway Fee',
                      'Artist Net',
                      'Status',
                      'Paid At',
                    ].map((col) => (
                      <th
                        key={col}
                        className="px-4 py-3 text-left text-xs font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-50">
                  {ledger.map((entry) => (
                    <tr key={entry.paymentId} className="hover:bg-stone-50/60 transition">
                      <td className="px-4 py-3 font-mono text-xs text-stone-600 whitespace-nowrap">
                        {entry.orderNumber}
                      </td>
                      <td className="px-4 py-3 text-stone-700 max-w-[160px] truncate">
                        {entry.artworkTitle ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-stone-700 whitespace-nowrap">
                        ${entry.grossAmount.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-red-500 whitespace-nowrap">
                        −${entry.platformFee.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-red-500 whitespace-nowrap">
                        −${entry.gatewayFee.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-green-700 font-semibold whitespace-nowrap">
                        ${entry.artistNet.toFixed(2)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={entry.paymentStatus} />
                      </td>
                      <td className="px-4 py-3 text-stone-500 whitespace-nowrap text-xs">
                        {entry.paidAt
                          ? new Date(entry.paidAt).toLocaleDateString('en-US', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
