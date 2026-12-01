import { ArtworkResponse } from './artwork.types';
import { GalleryVisibility } from './enums';

export interface GalleryItemResponse {
  galleryItemId: string;
  artworkId: string;
  sortOrder: number;
  notes: string | null;
  addedAt: string;
  artwork: ArtworkResponse;
}

export interface CustomerGalleryResponse {
  galleryId: string;
  customerId: string;
  customerName: string;
  galleryName: string;
  description: string | null;
  visibility: GalleryVisibility;
  shareToken: string;
  itemCount: number;
  items: GalleryItemResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface ArtistDashboardArtworkSummary extends ArtworkResponse {
  saveCount: number;
  activeBidOfferCount: number;
}

export interface ArtistDashboardResponse {
  totalWorks: number;
  totalViews: number;
  totalSaves: number;
  statusBreakdown: Record<string, number>;
  artworks: ArtistDashboardArtworkSummary[];
}
