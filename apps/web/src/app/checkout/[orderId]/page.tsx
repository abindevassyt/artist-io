'use client';

/**
 * /checkout/[orderId]/page.tsx
 *
 * Checkout page for CUSTOMER role.
 * - Fetches order summary from GET /api/orders/:orderId
 * - Calls POST /api/payments/checkout-session to get clientSecret + commission breakdown
 * - Provides "Simulate Payment" button → POST /api/payments/sandbox/settle
 * - Shows idempotent success state with link to /orders
 * - Sandbox badge when sandboxMode is true
 */

import { use, useEffect, useState } from 'react';
import Link from 'next/link';

interface OrderSummary {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  currency: string;
  subtotalAmount: number;
  totalAmount: number;
  shippingAmount: number;
  items: Array<{
    orderItemId: string;
    artworkId: string;
    unitPrice: number;
    artwork: { title: string };
  }>;
}

interface CheckoutSession {
  paymentId: string;
  clientSecret: string;
  sandboxMode: boolean;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
  commissionRatePercent: number;
  currency: string;
  paymentStatus: string;
}

interface SettlementResult {
  received: boolean;
  idempotent: boolean;
  paymentStatus: string;
  orderStatus: string;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
}

export default function CheckoutPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params);

  const [order, setOrder] = useState<OrderSummary | null>(null);
  const [session, setSession] = useState<CheckoutSession | null>(null);
  const [settlement, setSettlement] = useState<SettlementResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* ---- Fetch order and open checkout session ---- */
  useEffect(() => {
    if (!orderId) return;

    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        // Fetch order summary
        const orderRes = await fetch(`/api/orders/${orderId}`, { credentials: 'include' });
        if (!orderRes.ok) {
          const msg =
            ((await orderRes.json()) as { message?: string }).message ?? 'Failed to load order.';
          throw new Error(msg);
        }
        const orderData = (await orderRes.json()) as OrderSummary;
        setOrder(orderData);

        // Create checkout session
        const sessionRes = await fetch('/api/payments/checkout-session', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId, provider: 'STRIPE', paymentMethodChannel: 'CARD' }),
        });
        if (!sessionRes.ok) {
          const msg =
            ((await sessionRes.json()) as { message?: string }).message ??
            'Failed to create payment session.';
          throw new Error(msg);
        }
        const sessionData = (await sessionRes.json()) as CheckoutSession;
        setSession(sessionData);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
      } finally {
        setLoading(false);
      }
    };

    void init();
  }, [orderId]);

  /* ---- Simulate payment (sandbox) ---- */
  const handleSimulatePayment = async () => {
    if (!session) return;
    setSettling(true);
    setError(null);
    try {
      const res = await fetch('/api/payments/sandbox/settle', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      if (!res.ok) {
        const msg = ((await res.json()) as { message?: string }).message ?? 'Settlement failed.';
        throw new Error(msg);
      }
      const data = (await res.json()) as SettlementResult;
      setSettlement(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment simulation failed.');
    } finally {
      setSettling(false);
    }
  };

  /* ---- Render ---- */
  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="text-stone-500 animate-pulse text-lg">Loading checkout…</div>
      </main>
    );
  }

  if (error && !session) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="rounded-xl bg-red-50 border border-red-200 p-8 max-w-md text-center">
          <p className="text-red-700 font-medium">{error}</p>
          <Link href="/orders" className="mt-4 inline-block text-indigo-600 underline text-sm">
            Back to Orders
          </Link>
        </div>
      </main>
    );
  }

  /* Success state */
  if (settlement) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-stone-50 px-4">
        <div className="rounded-2xl bg-white shadow-xl p-10 max-w-lg w-full text-center">
          <div className="text-5xl mb-4">🎨</div>
          <h1 className="text-2xl font-bold text-stone-800 mb-2">Payment Confirmed!</h1>
          <p className="text-stone-500 mb-6 text-sm">
            {settlement.idempotent
              ? 'This payment was already settled (idempotent).'
              : 'Your artwork has been secured and is on its way.'}
          </p>
          <dl className="bg-stone-50 rounded-xl p-4 text-sm grid grid-cols-2 gap-y-2 text-left mb-6">
            <dt className="text-stone-500">Payment Status</dt>
            <dd className="font-medium text-stone-800">{settlement.paymentStatus}</dd>
            <dt className="text-stone-500">Order Status</dt>
            <dd className="font-medium text-stone-800">{settlement.orderStatus}</dd>
            <dt className="text-stone-500">Amount Paid</dt>
            <dd className="font-medium text-stone-800">${settlement.grossAmount.toFixed(2)}</dd>
          </dl>
          <Link
            href="/orders"
            className="inline-block bg-indigo-600 text-white rounded-lg px-6 py-2 text-sm font-medium hover:bg-indigo-700 transition"
          >
            View My Orders
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-50 py-12 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-bold text-stone-800">Checkout</h1>
          {session?.sandboxMode && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold px-3 py-1 border border-amber-200">
              🧪 Sandbox Mode
            </span>
          )}
        </div>

        {/* Order Summary */}
        {order && (
          <section className="bg-white rounded-2xl shadow-sm border border-stone-100 p-6 mb-6">
            <h2 className="text-sm font-semibold text-stone-500 uppercase tracking-wide mb-4">
              Order #{order.orderNumber}
            </h2>
            <ul className="divide-y divide-stone-100">
              {order.items.map((item) => (
                <li key={item.orderItemId} className="py-3 flex items-center justify-between">
                  <span className="text-stone-700 text-sm">{item.artwork.title}</span>
                  <span className="text-stone-800 font-medium text-sm">
                    ${item.unitPrice.toFixed(2)} {order.currency}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 pt-4 border-t border-stone-100 space-y-1 text-sm">
              <div className="flex justify-between text-stone-500">
                <span>Subtotal</span>
                <span>${order.subtotalAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-stone-500">
                <span>Shipping & Insurance</span>
                <span>${order.shippingAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-stone-800 font-semibold text-base pt-1">
                <span>Total</span>
                <span>
                  ${order.totalAmount.toFixed(2)} {order.currency}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Commission Breakdown */}
        {session && (
          <section className="bg-white rounded-2xl shadow-sm border border-stone-100 p-6 mb-6">
            <h2 className="text-sm font-semibold text-stone-500 uppercase tracking-wide mb-4">
              Payment Breakdown
            </h2>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-stone-500">Artwork Price (Gross)</dt>
                <dd className="text-stone-800 font-medium">${session.grossAmount.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone-500">
                  Platform Commission ({session.commissionRatePercent}%)
                </dt>
                <dd className="text-red-500 font-medium">−${session.platformFee.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-stone-500">Payment Gateway Fee</dt>
                <dd className="text-red-500 font-medium">−${session.gatewayFee.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between pt-2 border-t border-stone-100">
                <dt className="text-stone-700 font-semibold">Artist Net Payout</dt>
                <dd className="text-green-700 font-bold">${session.artistNet.toFixed(2)}</dd>
              </div>
            </dl>

            {session.sandboxMode && (
              <p className="mt-4 text-xs text-amber-600 bg-amber-50 rounded-lg p-3">
                <strong>Sandbox:</strong> No real Stripe key configured. Use the button below to
                simulate instant payment confirmation.
              </p>
            )}
          </section>
        )}

        {/* Error */}
        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 p-4 mb-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* CTA */}
        {session?.sandboxMode ? (
          <button
            onClick={() => void handleSimulatePayment()}
            disabled={settling}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold rounded-xl py-3 text-sm transition"
          >
            {settling ? 'Processing…' : '🧪 Simulate Payment'}
          </button>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm border border-stone-100 p-6 text-center text-stone-500 text-sm">
            Stripe Elements would render here with client_secret:{' '}
            <code className="text-xs bg-stone-100 rounded px-1">
              {session?.clientSecret?.slice(0, 20)}…
            </code>
          </div>
        )}

        <div className="mt-4 text-center">
          <Link href="/orders" className="text-sm text-stone-400 hover:text-stone-600 underline">
            Cancel and go back to orders
          </Link>
        </div>
      </div>
    </main>
  );
}
