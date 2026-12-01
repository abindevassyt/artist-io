'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { ArtworkStatus, PricingMode, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

interface AddToCartButtonProps {
  artworkId: string;
  pricingMode: PricingMode;
  status: ArtworkStatus;
}

export function AddToCartButton({ artworkId, pricingMode, status }: AddToCartButtonProps) {
  const { user, accessToken } = useAuth();
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (pricingMode !== PricingMode.FIXED) {
    return null;
  }

  if (user && user.role !== UserRole.CUSTOMER) {
    return null;
  }

  if (status !== ArtworkStatus.AVAILABLE) {
    return (
      <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
        {status}
      </span>
    );
  }

  const handleAdd = async () => {
    if (!accessToken) {
      setError('Sign in as a Collector to add artworks to your cart.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/cart/items', {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ artworkId }),
      });
      setAdded(true);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Could not add to cart.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      {added ? (
        <Link
          href="/cart"
          className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          In Cart · View Cart →
        </Link>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleAdd()}
          className="rounded-md bg-gallery-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
        >
          {busy ? 'Adding...' : 'Add to Cart'}
        </button>
      )}
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </div>
  );
}
