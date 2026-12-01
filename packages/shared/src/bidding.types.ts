import { ArtworkStatus, BidOfferStatus, BidOfferType, PricingMode } from './enums';

export interface BidOfferEventResponse {
  bidId: string;
  artworkId: string;
  customerId: string;
  customerName: string;
  amount: number;
  type: BidOfferType;
  bidStatus: BidOfferStatus;
  parentOfferId: string | null;
  message: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface AuctionStateResponse {
  artworkId: string;
  artworkTitle: string;
  status: ArtworkStatus;
  pricingMode: PricingMode;
  basePrice: number;
  minBidIncrement: number;
  currentHighestBid: number | null;
  minimumNextBid: number;
  reserveMet: boolean;
  bidCount: number;
  auctionStartAt: string | null;
  auctionEndAt: string | null;
  currency: string;
  bids: BidOfferEventResponse[];
  offers: BidOfferEventResponse[];
}

export interface AuctionBidPlacedPayload {
  artworkId: string;
  bid: BidOfferEventResponse;
  currentHighestBid: number;
  minimumNextBid: number;
  reserveMet: boolean;
  auctionEndAt: string | null;
  extendedByAntiSniping: boolean;
}

export interface AuctionClosedPayload {
  artworkId: string;
  won: boolean;
  winningBidId: string | null;
  winningCustomerId: string | null;
  orderId: string | null;
  finalAmount: number | null;
}

export interface ArtistOfferInboxItem {
  offer: BidOfferEventResponse;
  artworkTitle: string;
  artworkSlug: string;
  artworkStatus: ArtworkStatus;
  basePrice: number;
  currency: string;
}
