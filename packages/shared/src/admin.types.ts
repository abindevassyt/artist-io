import type { ArtworkStatus, DisputeStatus, KycStatus, PricingMode } from './enums';
import type { CategoryNode } from './artwork.types';

export interface AdminArtistQueueItem {
  userId: string;
  fullName: string;
  email: string;
  kycStatus: KycStatus;
  artistBio: string | null;
  portfolioUrls: string[];
  payoutAccountId: string | null;
  artworkCount: number;
  createdAt: string;
}

export interface AdminArtworkQueueItem {
  artworkId: string;
  title: string;
  slug: string;
  artistId: string;
  artistName: string;
  status: ArtworkStatus;
  pricingMode: PricingMode;
  listPrice: number;
  currency: string;
  medium: string;
  yearCreated: number | null;
  provenance: string | null;
  primaryCategoryName: string | null;
  createdAt: string;
}

export interface AdminCategoryNode extends CategoryNode {
  commissionRatePercent: number | null;
}

export interface AdminCommissionConfigResponse {
  defaultCommissionPercent: number;
  estimatedGatewayFeePercent: number;
  categories: AdminCategoryNode[];
}

export type EscrowOverrideAction = 'RELEASE_ESCROW' | 'REFUND_BUYER';

export interface AdminDisputeResponse {
  disputeId: string;
  orderId: string;
  orderNumber: string;
  shipmentId: string | null;
  openedByUserId: string;
  openedByName: string;
  reason: string;
  description: string;
  evidenceUrls: string[];
  status: DisputeStatus;
  resolutionNotes: string | null;
  resolvedByUserId: string | null;
  resolvedAt: string | null;
  createdAt: string;
}
