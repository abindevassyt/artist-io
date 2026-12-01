import { ArtworkOrientation, ArtworkStatus, PricingMode, TaxonomyAxis } from './enums';

export interface CategoryNode {
  categoryId: string;
  parentId: string | null;
  name: string;
  slug: string;
  taxonomyAxis: TaxonomyAxis;
  description: string | null;
  sortOrder: number;
}

export interface ArtworkMediaUrls {
  thumbnailAvifUrl: string | null;
  thumbnailWebpUrl: string | null;
  cardUrl: string | null;
  zoomPreviewUrl: string | null;
  expiresAt: string;
}

export interface ArtworkResponse {
  artworkId: string;
  artistId: string;
  artistName: string;
  categoryId: string;
  categories: CategoryNode[];
  title: string;
  slug: string;
  description: string;
  medium: string;
  substrate: string;
  dimensionsCm: string;
  widthCm: number;
  heightCm: number;
  depthCm: number | null;
  orientation: ArtworkOrientation;
  dominantColors: string[];
  yearCreated: number;
  editionInfo: string;
  provenance: string | null;
  tags: string[];
  pricingMode: PricingMode;
  basePrice: number;
  reservePrice: number | null;
  minBidIncrement: number | null;
  currency: string;
  status: ArtworkStatus;
  auctionStartAt: string | null;
  auctionEndAt: string | null;
  isWatermarked: boolean;
  originalityApproved: boolean;
  viewCount: number;
  media: ArtworkMediaUrls;
  createdAt: string;
}
