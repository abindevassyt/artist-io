'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import type {
  ArtworkResponse,
  AuctionBidPlacedPayload,
  AuctionClosedPayload,
  AuctionStateResponse,
  BidOfferEventResponse,
} from '@art-gallery/shared';
import { BidOfferStatus, PricingMode, UserRole } from '@art-gallery/shared';
import { useAuth } from '@/components/AuthProvider';
import { ApiRequestError, apiRequest } from '@/lib/api-client';

interface LiveBiddingPanelProps {
  artwork: ArtworkResponse;
}

export function LiveBiddingPanel({ artwork }: LiveBiddingPanelProps) {
  const { user, accessToken } = useAuth();
  const [state, setState] = useState<AuctionStateResponse | null>(null);
  const [bidAmount, setBidAmount] = useState('');
  const [offerAmount, setOfferAmount] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wonOrderId, setWonOrderId] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const path = accessToken
        ? `/api/bidding/${artwork.artworkId}/my-state`
        : `/api/bidding/${artwork.artworkId}`;
      const data = await apiRequest<AuctionStateResponse>(path, { accessToken });
      setState(data);
      setBidAmount(String(data.minimumNextBid));
    } catch {
      // Ignore transient load error
    }
  }, [artwork.artworkId, accessToken]);

  useEffect(() => {
    if (artwork.pricingMode !== PricingMode.VARIABLE) return;
    void loadState();
  }, [artwork.pricingMode, loadState]);

  useEffect(() => {
    if (artwork.pricingMode !== PricingMode.VARIABLE) return;
    const wsBase = process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000';
    const socket = io(`${wsBase.replace(/\/$/, '')}/auctions`, {
      auth: accessToken ? { token: accessToken } : undefined,
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('auction:join', { artworkId: artwork.artworkId });
    });

    socket.on('auction:bid_placed', (payload: AuctionBidPlacedPayload) => {
      if (payload.artworkId !== artwork.artworkId) return;
      setState((prev) =>
        prev
          ? {
              ...prev,
              currentHighestBid: payload.currentHighestBid,
              minimumNextBid: payload.minimumNextBid,
              reserveMet: payload.reserveMet,
              auctionEndAt: payload.auctionEndAt,
              bidCount: prev.bidCount + 1,
              bids: [payload.bid, ...prev.bids],
            }
          : prev,
      );
      setBidAmount(String(payload.minimumNextBid));
      setLiveNotice(
        payload.extendedByAntiSniping
          ? `New bid $${payload.currentHighestBid.toLocaleString()} — 2-minute anti-sniping extension triggered!`
          : `Live bid received: $${payload.currentHighestBid.toLocaleString()}`,
      );
    });

    socket.on('auction:closed', (payload: AuctionClosedPayload) => {
      if (payload.artworkId !== artwork.artworkId) return;
      if (payload.won && payload.winningCustomerId === user?.userId && payload.orderId) {
        setWonOrderId(payload.orderId);
      }
      setLiveNotice(
        payload.won
          ? `Auction/Sale finalized at $${payload.finalAmount?.toLocaleString() ?? ''}!`
          : 'Auction closed without meeting reserve.',
      );
      void loadState();
    });

    socket.on('offer:updated', (payload: { artworkId: string; offer: BidOfferEventResponse }) => {
      if (payload.artworkId !== artwork.artworkId) return;
      void loadState();
    });

    return () => {
      socket.emit('auction:leave', { artworkId: artwork.artworkId });
      socket.disconnect();
    };
  }, [artwork.artworkId, artwork.pricingMode, accessToken, user?.userId, loadState]);

  if (artwork.pricingMode !== PricingMode.VARIABLE) {
    return null;
  }

  const handlePlaceBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      setError('Sign in as a Collector to place bids.');
      return;
    }
    setError(null);
    try {
      await apiRequest(`/api/bidding/${artwork.artworkId}/bids`, {
        method: 'POST',
        accessToken,
        body: JSON.stringify({ amount: Number(bidAmount) }),
      });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Bid failed.');
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      setError('Sign in as a Collector to submit binding offers.');
      return;
    }
    setError(null);
    try {
      await apiRequest(`/api/bidding/${artwork.artworkId}/offers`, {
        method: 'POST',
        accessToken,
        body: JSON.stringify({
          amount: Number(offerAmount),
          message: offerMessage.trim() || undefined,
        }),
      });
      setOfferAmount('');
      setOfferMessage('');
      setLiveNotice('Binding offer submitted to the artist.');
      await loadState();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Offer submission failed.');
    }
  };

  const handleAcceptCounter = async (offerId: string) => {
    if (!accessToken) return;
    setError(null);
    try {
      const res = await apiRequest<{ order: { orderId: string } }>(
        `/api/bidding/offers/${offerId}/accept-counter`,
        {
          method: 'POST',
          accessToken,
        },
      );
      setWonOrderId(res.order.orderId);
      setLiveNotice('Counter-offer accepted! Payable checkout order created.');
      await loadState();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.details.join(' ') : 'Accept counter failed.');
    }
  };

  return (
    <section className="space-y-5 rounded-xl border border-gallery-border bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gallery-border pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-gallery-accent">
            Live WebSocket Auction &amp; Offer Desk
          </p>
          <h2 className="mt-1 text-lg font-semibold text-gallery-ink">
            Current Bid:{' '}
            {state?.currentHighestBid
              ? `$${state.currentHighestBid.toLocaleString()} ${artwork.currency}`
              : `Starting at $${artwork.basePrice.toLocaleString()} ${artwork.currency}`}
          </h2>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            state?.reserveMet ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
          }`}
        >
          {state?.reserveMet ? 'Reserve Met' : 'Reserve Not Yet Met'}
        </span>
      </div>

      {state?.auctionEndAt && (
        <p className="text-xs text-gallery-muted">
          Auction closes: <strong>{new Date(state.auctionEndAt).toLocaleString()}</strong> (2-min
          anti-sniping protection active)
        </p>
      )}

      {liveNotice && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
          {liveNotice}
        </div>
      )}

      {wonOrderId && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          Congratulations! Your winning checkout order is ready.{' '}
          <Link href="/orders" className="font-semibold underline">
            Go to Orders →
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {(!user || user.role === UserRole.CUSTOMER) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <form
            onSubmit={(e) => void handlePlaceBid(e)}
            className="space-y-2 rounded-lg border border-gallery-border p-4"
          >
            <p className="text-xs font-semibold text-gallery-ink">
              Place Live Bid (Min: ${state?.minimumNextBid.toLocaleString() ?? artwork.basePrice})
            </p>
            <div className="flex gap-2">
              <input
                type="number"
                step="1"
                required
                value={bidAmount}
                onChange={(e) => setBidAmount(e.target.value)}
                className="w-full rounded border border-gallery-border px-2.5 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="rounded bg-gallery-ink px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Bid
              </button>
            </div>
          </form>

          <form
            onSubmit={(e) => void handleSubmitOffer(e)}
            className="space-y-2 rounded-lg border border-gallery-border p-4"
          >
            <p className="text-xs font-semibold text-gallery-ink">Make a Binding Offer</p>
            <input
              type="number"
              step="1"
              required
              placeholder="Offer USD"
              value={offerAmount}
              onChange={(e) => setOfferAmount(e.target.value)}
              className="w-full rounded border border-gallery-border px-2.5 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Optional note to artist"
              value={offerMessage}
              onChange={(e) => setOfferMessage(e.target.value)}
              className="w-full rounded border border-gallery-border px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="w-full rounded border border-gallery-ink py-1.5 text-xs font-semibold text-gallery-ink hover:bg-stone-100"
            >
              Submit Binding Offer
            </button>
          </form>
        </div>
      )}

      {state && state.offers.length > 0 && (
        <div className="space-y-2 border-t border-gallery-border pt-3">
          <p className="text-xs font-semibold text-gallery-ink">Your Offer Negotiation</p>
          {state.offers.map((offer) => (
            <div
              key={offer.bidId}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-gallery-border px-3 py-2 text-xs"
            >
              <span>
                <strong>${offer.amount.toLocaleString()}</strong> · {offer.bidStatus}
                {offer.message ? ` — "${offer.message}"` : ''}
              </span>
              {offer.parentOfferId && offer.bidStatus === BidOfferStatus.COUNTERED && (
                <button
                  type="button"
                  onClick={() => void handleAcceptCounter(offer.bidId)}
                  className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white"
                >
                  Accept Counter &amp; Create Order
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {state && state.bids.length > 0 && (
        <div className="space-y-1.5 border-t border-gallery-border pt-3">
          <p className="text-xs font-semibold text-gallery-ink">Recent Bids ({state.bidCount})</p>
          <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-gallery-muted">
            {state.bids.slice(0, 8).map((b) => (
              <li key={b.bidId} className="flex justify-between">
                <span>
                  {b.customerName} ({b.bidStatus})
                </span>
                <span className="font-semibold text-gallery-ink">${b.amount.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
