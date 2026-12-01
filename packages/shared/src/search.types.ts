import { ArtworkResponse, CategoryNode } from './artwork.types';
import { ArtworkOrientation, PricingMode, TaxonomyAxis } from './enums';

export type CatalogSortOption = 'newest' | 'price_asc' | 'price_desc';

export interface CatalogSearchQuery {
  q?: string;
  category?: string;
  movement?: string;
  mediumCategory?: string;
  subject?: string;
  color?: string;
  orientation?: ArtworkOrientation;
  minWidthCm?: number;
  maxWidthCm?: number;
  minHeightCm?: number;
  maxHeightCm?: number;
  minPrice?: number;
  maxPrice?: number;
  pricingMode?: PricingMode;
  sort?: CatalogSortOption;
  page?: number;
  limit?: number;
}

export interface FacetBucket {
  value: string;
  label: string;
  count: number;
}

export interface CatalogBreadcrumb {
  categoryId: string;
  name: string;
  slug: string;
  taxonomyAxis: TaxonomyAxis;
}

export interface CatalogSearchResponse {
  items: ArtworkResponse[];
  total: number;
  page: number;
  limit: number;
  processingTimeMs: number;
  engine: 'meilisearch' | 'postgres';
  facets: {
    movement: FacetBucket[];
    medium: FacetBucket[];
    subject: FacetBucket[];
    orientation: FacetBucket[];
    pricingMode: FacetBucket[];
    colorFamilies: FacetBucket[];
  };
  breadcrumbs: CatalogBreadcrumb[];
  categories: CategoryNode[];
}
