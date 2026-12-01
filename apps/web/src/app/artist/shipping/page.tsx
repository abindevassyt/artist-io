'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ShipmentResponse, TrackingWebhookResult } from '@art-gallery/shared';
import { ShippingStatus, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest, downloadAuthorizedFile } from '@/lib/api-client';

export default function ArtistShippingPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [shipments, setShipments] = useState<ShipmentResponse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await apiRequest<ShipmentResponse[]>('/api/shipments/artist/queue', {
        accessToken,
      });
      setShipments(data);
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load shipping queue.',
      );
    }
  }, [accessToken]);

  useEffect(() => {
    if (user?.role === UserRole.ARTIST && accessToken) {
      void loadQueue();
    }
  }, [user, accessToken, loadQueue]);

  const handleDownloadPdf = async (path: string, fallbackName: string) => {
    if (!accessToken) return;
    setError(null);
    try {
      await downloadAuthorizedFile(path, accessToken, fallbackName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    }
  };

  const handleAdvanceTracking = async (shipmentId: string, status: ShippingStatus) => {
    if (!accessToken) return;
    setBusyId(shipmentId);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<TrackingWebhookResult>(
        `/api/shipments/${shipmentId}/sandbox/track`,
        {
          method: 'POST',
          accessToken,
          body: JSON.stringify({ status }),
        },
      );
      setNotice(
        result.escrowReleased
          ? `Tracking updated to ${result.shippingStatus}. Collector delivery confirmed — escrow payout released!`
          : `Tracking updated to ${result.shippingStatus} (Order status: ${result.orderStatus}).`,
      );
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to update tracking.',
      );
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12 text-sm text-gallery-muted">
        Loading artist shipping queue...
      </main>
    );
  }

  if (!user || user.role !== UserRole.ARTIST) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12 text-center">
        <p className="text-sm text-gallery-muted">Artist access required.</p>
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
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-gallery-border pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
            Insured Fine-Art Logistics
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">
            Packing &amp; Shipping Queue
          </h1>
        </div>
        <Link href="/artist/escrow" className="text-xs font-semibold text-gallery-accent underline">
          View Escrow Ledger
        </Link>
      </header>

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

      {shipments.length === 0 ? (
        <div className="rounded-xl border border-gallery-border bg-white p-10 text-center text-sm text-gallery-muted">
          No paid orders awaiting shipment yet.
        </div>
      ) : (
        <div className="space-y-6">
          {shipments.map((shipment) => (
            <article
              key={shipment.shipmentId}
              className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gallery-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-gallery-ink">
                    Order {shipment.orderNumber} · {shipment.carrier}
                  </h2>
                  <p className="font-mono text-xs text-gallery-muted">
                    Tracking: {shipment.trackingNumber ?? 'Pending'} · Insured Value: $
                    {shipment.insuredValue.toLocaleString()}
                  </p>
                </div>
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-gallery-ink">
                  {shipment.shippingStatus}
                </span>
              </div>

              {shipment.packingGuidelines.length > 0 && (
                <div className="rounded-lg bg-stone-50 p-4 text-xs space-y-2">
                  <p className="font-semibold uppercase tracking-wide text-gallery-ink">
                    Artist Packing Guidelines
                  </p>
                  {shipment.packingGuidelines.map((guide) => (
                    <div key={guide.artworkId} className="space-y-1">
                      <p className="font-medium text-gallery-ink">
                        {guide.artworkTitle} ({guide.dimensionsCm})
                        {guide.cratingRequired ? ' · Crate Required' : ''}
                      </p>
                      <ul className="list-disc pl-5 text-gallery-muted space-y-0.5">
                        {guide.instructions.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {shipment.labelUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleDownloadPdf(
                        shipment.labelUrl!,
                        `LABEL-${shipment.orderNumber}.pdf`,
                      )
                    }
                    className="rounded-lg border border-gallery-border px-3 py-1.5 font-medium text-gallery-ink hover:bg-stone-50"
                  >
                    Download Insured Label (PDF)
                  </button>
                )}
                {shipment.coaPdfUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleDownloadPdf(shipment.coaPdfUrl!, `COA-${shipment.orderNumber}.pdf`)
                    }
                    className="rounded-lg border border-gallery-border px-3 py-1.5 font-medium text-gallery-ink hover:bg-stone-50"
                  >
                    Certificate of Authenticity (PDF)
                  </button>
                )}
              </div>

              {shipment.shippingStatus !== ShippingStatus.DELIVERED && (
                <div className="flex flex-wrap items-center gap-2 border-t border-gallery-border pt-3 text-xs">
                  <span className="text-gallery-muted mr-1">Sandbox Courier Webhook:</span>
                  {shipment.shippingStatus === ShippingStatus.LABEL_CREATED && (
                    <button
                      type="button"
                      disabled={busyId === shipment.shipmentId}
                      onClick={() =>
                        void handleAdvanceTracking(shipment.shipmentId, ShippingStatus.IN_TRANSIT)
                      }
                      className="rounded-lg bg-gallery-ink px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Dispatch (In Transit)
                    </button>
                  )}
                  {(shipment.shippingStatus === ShippingStatus.LABEL_CREATED ||
                    shipment.shippingStatus === ShippingStatus.IN_TRANSIT) && (
                    <button
                      type="button"
                      disabled={busyId === shipment.shipmentId}
                      onClick={() =>
                        void handleAdvanceTracking(
                          shipment.shipmentId,
                          ShippingStatus.OUT_FOR_DELIVERY,
                        )
                      }
                      className="rounded-lg border border-gallery-ink px-3 py-1.5 font-medium text-gallery-ink hover:bg-stone-50 disabled:opacity-50"
                    >
                      Out for Delivery
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === shipment.shipmentId}
                    onClick={() =>
                      void handleAdvanceTracking(shipment.shipmentId, ShippingStatus.DELIVERED)
                    }
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    Confirm Delivery &amp; Release Escrow
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
