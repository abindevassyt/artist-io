'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import type { CartSummaryResponse, OrderResponse } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

export default function CartPage() {
  const { user, accessToken, isLoading } = useAuth();
  const [cart, setCart] = useState<CartSummaryResponse | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [showAddressForm, setShowAddressForm] = useState(false);

  const [recipientName, setRecipientName] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [countryCode, setCountryCode] = useState('US');

  const [reservedOrder, setReservedOrder] = useState<OrderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCart = useCallback(
    async (addressId?: string) => {
      if (!accessToken) return;
      try {
        const qs = addressId ? `?addressId=${encodeURIComponent(addressId)}` : '';
        const data = await apiRequest<CartSummaryResponse>(`/api/cart${qs}`, { accessToken });
        setCart(data);
        setSelectedAddressId(data.selectedAddressId ?? '');
      } catch (err) {
        setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Failed to load cart.');
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (user?.role === UserRole.CUSTOMER && accessToken) {
      void loadCart();
    }
  }, [user, accessToken, loadCart]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12 text-sm text-gallery-muted">
        Loading your shopping cart...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12 text-center">
        <Link href="/login" className="rounded-lg bg-gallery-ink px-4 py-2 text-sm text-white">
          Sign In as Collector
        </Link>
      </main>
    );
  }

  if (user.role !== UserRole.CUSTOMER) {
    return (
      <main className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-8">
          <h1 className="text-lg font-semibold text-red-900">Collector Account Required</h1>
          <p className="mt-1 text-sm text-red-800">
            Cart checkout is restricted to CUSTOMER accounts.
          </p>
        </div>
      </main>
    );
  }

  const toggleAddOn = async (
    artworkId: string,
    field: 'includeFraming' | 'includeCrating',
    nextVal: boolean,
  ) => {
    if (!accessToken) return;
    setError(null);
    try {
      const updated = await apiRequest<CartSummaryResponse>(`/api/cart/items/${artworkId}`, {
        method: 'PATCH',
        accessToken,
        body: JSON.stringify({ [field]: nextVal }),
      });
      setCart(updated);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Update failed.');
    }
  };

  const removeItem = async (artworkId: string) => {
    if (!accessToken) return;
    try {
      const updated = await apiRequest<CartSummaryResponse>(`/api/cart/items/${artworkId}`, {
        method: 'DELETE',
        accessToken,
      });
      setCart(updated);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Remove failed.');
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    try {
      const created = await apiRequest<{ addressId: string }>('/api/addresses', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          recipientName,
          line1,
          city,
          state,
          postalCode,
          countryCode,
          isDefault: true,
        }),
      });
      setShowAddressForm(false);
      setRecipientName('');
      setLine1('');
      setCity('');
      setState('');
      setPostalCode('');
      await loadCart(created.addressId);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Address creation failed.');
    }
  };

  const handleCheckout = async () => {
    if (!accessToken) return;
    setBusy(true);
    setError(null);
    try {
      const order = await apiRequest<OrderResponse>('/api/orders/checkout', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          shippingAddressId: selectedAddressId || undefined,
        }),
      });
      setReservedOrder(order);
      await loadCart();
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.details.join(' ') : 'Checkout reservation failed.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-gallery-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gallery-accent">
            Multi-Artist Fixed-Price Cart &amp; Atomic Reservation
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-gallery-ink">Shopping Cart</h1>
        </div>
        <Link href="/orders" className="text-xs font-semibold text-gallery-accent underline">
          View Orders &amp; Active Reservations →
        </Link>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {reservedOrder && (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-800">
            15-Minute Atomic Lock Acquired · Order {reservedOrder.orderNumber}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-emerald-950">
            Artworks Reserved for Payment (${reservedOrder.totalAmount.toLocaleString()}{' '}
            {reservedOrder.currency})
          </h2>
          <p className="mt-1 text-sm text-emerald-900">
            Status: <strong>{reservedOrder.orderStatus}</strong> · Reservation expires at{' '}
            {reservedOrder.reservationExpiresAt
              ? new Date(reservedOrder.reservationExpiresAt).toLocaleTimeString()
              : 'N/A'}
            . No other buyer can purchase these unique works while your lock is active.
          </p>
          <Link
            href="/orders"
            className="mt-3 inline-block rounded-lg bg-emerald-800 px-4 py-2 text-xs font-semibold text-white"
          >
            Manage Reserved Order
          </Link>
        </section>
      )}

      {cart && cart.items.length === 0 ? (
        <div className="rounded-xl border border-gallery-border bg-white p-10 text-center">
          <p className="text-sm text-gallery-muted">Your shopping cart is currently empty.</p>
          <Link
            href="/catalog"
            className="mt-4 inline-block rounded-lg bg-gallery-ink px-4 py-2 text-xs font-semibold text-white"
          >
            Browse Fixed-Price Artworks
          </Link>
        </div>
      ) : (
        cart && (
          <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
            <section className="space-y-4">
              <p className="text-xs font-medium text-gallery-muted">
                {cart.items.length} unique work(s) from {cart.artistCount} independent artist(s)
              </p>

              {cart.items.map((item) => (
                <article
                  key={item.cartItemId}
                  className="rounded-xl border border-gallery-border bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <Link
                        href={`/artworks/${item.artwork.slug}`}
                        className="text-base font-semibold text-gallery-ink hover:text-gallery-accent"
                      >
                        {item.artwork.title}
                      </Link>
                      <p className="text-xs text-gallery-muted">
                        Artist: {item.artwork.artistName} · {item.artwork.dimensionsCm}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-semibold text-gallery-ink">
                        ${item.artwork.basePrice.toLocaleString()} {item.artwork.currency}
                      </p>
                      <button
                        type="button"
                        onClick={() => void removeItem(item.artworkId)}
                        className="mt-1 text-xs text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-6 border-t border-gallery-border pt-3 text-xs">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={item.includeFraming}
                        onChange={(e) =>
                          void toggleAddOn(item.artworkId, 'includeFraming', e.target.checked)
                        }
                      />
                      <span>Add Archival Framing</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={item.includeCrating}
                        onChange={(e) =>
                          void toggleAddOn(item.artworkId, 'includeCrating', e.target.checked)
                        }
                      />
                      <span>Add Museum Wood Crating</span>
                    </label>
                    {item.framingCratingFee > 0 && (
                      <span className="font-semibold text-gallery-ink">
                        Add-ons: +${item.framingCratingFee.toLocaleString()}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </section>

            <aside className="space-y-6 rounded-xl border border-gallery-border bg-white p-6 shadow-sm">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-gallery-ink">Shipping Address</h2>
                  <button
                    type="button"
                    onClick={() => setShowAddressForm((prev) => !prev)}
                    className="text-xs font-semibold text-gallery-accent hover:underline"
                  >
                    {showAddressForm ? 'Cancel' : '+ Add Address'}
                  </button>
                </div>

                {cart.addresses.length > 0 ? (
                  <select
                    value={selectedAddressId}
                    onChange={(e) => {
                      setSelectedAddressId(e.target.value);
                      void loadCart(e.target.value);
                    }}
                    className="mt-2 w-full rounded-lg border border-gallery-border px-3 py-2 text-xs"
                  >
                    {cart.addresses.map((addr) => (
                      <option key={addr.addressId} value={addr.addressId}>
                        {addr.label}: {addr.recipientName}, {addr.line1}, {addr.city} (
                        {addr.countryCode})
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-2 text-xs text-amber-700">
                    Add a delivery address to calculate insured shipping and reserve artworks.
                  </p>
                )}

                {showAddressForm && (
                  <form onSubmit={(e) => void handleAddAddress(e)} className="mt-3 space-y-2">
                    <input
                      type="text"
                      required
                      placeholder="Recipient Name"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="w-full rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Street Address"
                      value={line1}
                      onChange={(e) => setLine1(e.target.value)}
                      className="w-full rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="City"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        required
                        placeholder="State"
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                        className="rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Postal Code"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        className="rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        required
                        maxLength={2}
                        placeholder="Country (US/IN)"
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                        className="rounded border border-gallery-border px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded bg-gallery-ink py-1.5 text-xs font-semibold text-white"
                    >
                      Save Shipping Address
                    </button>
                  </form>
                )}
              </div>

              <div className="space-y-2 border-t border-gallery-border pt-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-gallery-muted">Artworks Subtotal</span>
                  <span className="font-semibold">${cart.subtotalAmount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gallery-muted">Framing &amp; Crating Add-ons</span>
                  <span className="font-semibold">${cart.framingCratingFee.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gallery-muted">Carrier Fine-Art Rate</span>
                  <span>${cart.shippingEstimate.carrierRate.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gallery-muted">Transit Insurance (0.8%)</span>
                  <span>${cart.shippingEstimate.transitInsuranceFee.toLocaleString()}</span>
                </div>
                {cart.shippingEstimate.multiArtistHandlingFee > 0 && (
                  <div className="flex justify-between">
                    <span className="text-gallery-muted">Multi-Artist Consolidation</span>
                    <span>${cart.shippingEstimate.multiArtistHandlingFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-gallery-border pt-3 text-base font-semibold text-gallery-ink">
                  <span>Estimated Total</span>
                  <span>
                    ${cart.totalAmount.toLocaleString()} {cart.currency}
                  </span>
                </div>
                <p className="text-[11px] text-gallery-muted">
                  Transit estimate: {cart.shippingEstimate.estimatedTransitDays}
                </p>
              </div>

              <button
                type="button"
                disabled={busy || !selectedAddressId}
                onClick={() => void handleCheckout()}
                className="w-full rounded-lg bg-gallery-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
              >
                {busy
                  ? 'Acquiring Atomic Reservation Lock...'
                  : 'Reserve Artworks & Checkout (15-min Lock)'}
              </button>
            </aside>
          </div>
        )
      )}
    </main>
  );
}
