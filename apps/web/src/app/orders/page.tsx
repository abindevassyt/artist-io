'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { OrderResponse, ShipmentResponse } from '@art-gallery/shared';
import { OrderStatus, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest, downloadAuthorizedFile } from '@/lib/api-client';

export default function OrdersPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [shipmentsByOrder, setShipmentsByOrder] = useState<Record<string, ShipmentResponse[]>>({});
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await apiRequest<OrderResponse[]>('/api/orders', { accessToken });
      setOrders(data);

      const shippable = data.filter((o) =>
        [
          OrderStatus.PAID,
          OrderStatus.PROCESSING,
          OrderStatus.SHIPPED,
          OrderStatus.DELIVERED,
        ].includes(o.orderStatus),
      );
      const entries = await Promise.all(
        shippable.map(async (order) => {
          try {
            const list = await apiRequest<ShipmentResponse[]>(
              `/api/shipments/orders/${order.orderId}`,
              { accessToken },
            );
            return [order.orderId, list] as const;
          } catch {
            return [order.orderId, []] as const;
          }
        }),
      );
      setShipmentsByOrder(Object.fromEntries(entries));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load orders.');
    }
  }, [accessToken]);

  const handleDownloadPdf = async (path: string, filename: string) => {
    if (!accessToken) return;
    setError(null);
    try {
      await downloadAuthorizedFile(path, accessToken, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    }
  };

  useEffect(() => {
    if (user?.role === UserRole.CUSTOMER && accessToken) {
      void loadOrders();
    }
  }, [user, accessToken, loadOrders]);

  const handleCancel = async (orderId: string) => {
    if (!accessToken) return;
    setError(null);
    try {
      await apiRequest(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        accessToken,
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Cancel failed.');
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-sm text-gallery-muted">
        Loading orders...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12 text-center">
        <Link href="/login" className="rounded-lg bg-gallery-ink px-4 py-2 text-sm text-white">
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
            Collector Orders &amp; Reservations
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">Order History</h1>
        </div>
        <Link href="/cart" className="text-xs font-semibold text-gallery-accent underline">
          Return to Cart
        </Link>
      </header>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-xl border border-gallery-border bg-white p-10 text-center text-sm text-gallery-muted">
          No orders yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <article
              key={order.orderId}
              className="rounded-xl border border-gallery-border bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gallery-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-gallery-ink">{order.orderNumber}</h2>
                  <p className="text-xs text-gallery-muted">
                    Placed {new Date(order.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-gallery-ink">
                    {order.orderStatus}
                  </span>
                  <span className="text-sm font-semibold text-gallery-ink">
                    ${order.totalAmount.toLocaleString()} {order.currency}
                  </span>
                </div>
              </div>

              <ul className="mt-3 space-y-2 text-xs">
                {order.items.map((item) => (
                  <li key={item.orderItemId} className="flex justify-between">
                    <span>
                      <strong>{item.artworkTitle}</strong> by {item.artistName}
                    </span>
                    <span>
                      ${item.unitPrice.toLocaleString()} (+$
                      {item.framingCratingFee.toLocaleString()} add-ons)
                    </span>
                  </li>
                ))}
              </ul>

              {order.orderStatus === OrderStatus.PENDING_PAYMENT && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gallery-border pt-3 text-xs">
                  <span className="text-amber-800">
                    Reservation expires at{' '}
                    {order.reservationExpiresAt
                      ? new Date(order.reservationExpiresAt).toLocaleTimeString()
                      : 'N/A'}
                  </span>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/checkout/${order.orderId}`}
                      className="rounded bg-gallery-ink px-3 py-1 font-medium text-white hover:opacity-90"
                    >
                      Complete Payment
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleCancel(order.orderId)}
                      className="rounded border border-red-200 px-3 py-1 font-medium text-red-700 hover:bg-red-50"
                    >
                      Release Reservation
                    </button>
                  </div>
                </div>
              )}

              {(shipmentsByOrder[order.orderId]?.length ?? 0) > 0 && (
                <div className="mt-4 space-y-3 border-t border-gallery-border pt-4 text-xs">
                  {shipmentsByOrder[order.orderId]!.map((shipment) => (
                    <div key={shipment.shipmentId} className="rounded-lg bg-stone-50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-gallery-ink">
                          {shipment.carrier} · Tracking: {shipment.trackingNumber ?? 'Pending'}
                        </span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-gallery-ink border border-gallery-border">
                          {shipment.shippingStatus}
                        </span>
                      </div>
                      {shipment.trackingEvents.length > 0 && (
                        <ul className="space-y-1 text-gallery-muted">
                          {shipment.trackingEvents.map((ev, idx) => (
                            <li key={idx}>
                              <strong>{ev.status}</strong> — {ev.description} (
                              {new Date(ev.occurredAt).toLocaleString()})
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {shipment.coaPdfUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownloadPdf(
                                shipment.coaPdfUrl!,
                                `COA-${order.orderNumber}.pdf`,
                              )
                            }
                            className="rounded border border-gallery-border bg-white px-3 py-1 font-medium text-gallery-ink hover:bg-stone-100"
                          >
                            Certificate of Authenticity (PDF)
                          </button>
                        )}
                        {shipment.invoicePdfUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownloadPdf(
                                shipment.invoicePdfUrl!,
                                `INV-${order.orderNumber}.pdf`,
                              )
                            }
                            className="rounded border border-gallery-border bg-white px-3 py-1 font-medium text-gallery-ink hover:bg-stone-100"
                          >
                            Download Invoice (PDF)
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
