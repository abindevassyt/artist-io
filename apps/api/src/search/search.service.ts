import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ArtworkResponse,
  CatalogBreadcrumb,
  CatalogSearchQuery,
  CatalogSearchResponse,
  CategoryNode,
  FacetBucket,
} from '@art-gallery/shared';
import { ArtworkOrientation, ArtworkStatus, PricingMode, TaxonomyAxis } from '@art-gallery/shared';
import { Index, MeiliSearch } from 'meilisearch';
import { MediaStorageService } from '../media/media-storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { classifyHexToPaletteFamily, matchesTypoTolerantQuery } from './color-palette.util';

const ARTWORKS_INDEX = 'artworks';

const PUBLIC_CATALOG_STATUSES = [
  ArtworkStatus.AVAILABLE,
  ArtworkStatus.IN_AUCTION,
  ArtworkStatus.RESERVED,
];

interface MeilisearchArtworkDocument {
  artworkId: string;
  artistId: string;
  artistName: string;
  categoryId: string;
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
  colorFamilies: string[];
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
  thumbnailKey: string | null;
  cardKey: string | null;
  zoomPreviewKey: string | null;
  isWatermarked: boolean;
  originalityApproved: boolean;
  viewCount: number;
  createdAt: string;
  createdAtTs: number;
  movementSlugs: string[];
  mediumSlugs: string[];
  subjectSlugs: string[];
  allCategorySlugs: string[];
  allCategoryNames: string[];
  categories: CategoryNode[];
}

interface HydratedArtworkRow {
  artworkId: string;
  artistId: string;
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  medium: string;
  substrate: string;
  dimensionsCm: string;
  widthCm: { toString(): string };
  heightCm: { toString(): string };
  depthCm: { toString(): string } | null;
  orientation: string;
  dominantColors: string[];
  yearCreated: number;
  editionInfo: string;
  provenance: string | null;
  tags: string[];
  pricingMode: string;
  basePrice: { toString(): string };
  reservePrice: { toString(): string } | null;
  minBidIncrement: { toString(): string } | null;
  currency: string;
  status: string;
  auctionStartAt: Date | null;
  auctionEndAt: Date | null;
  thumbnailKey: string | null;
  cardKey: string | null;
  zoomPreviewKey: string | null;
  isWatermarked: boolean;
  originalityApproved: boolean;
  viewCount: number;
  createdAt: Date;
  artist: { fullName: string };
  artworkCategories: Array<{
    category: {
      categoryId: string;
      parentId: string | null;
      name: string;
      slug: string;
      taxonomyAxis: string;
      description: string | null;
      sortOrder: number;
    };
  }>;
}

@Injectable()
export class SearchService implements OnModuleInit {
  private readonly logger = new Logger(SearchService.name);
  private readonly meiliClient: MeiliSearch | null;
  private meiliIndexConfigured = false;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MediaStorageService) private readonly mediaStorage: MediaStorageService,
  ) {
    const meiliHost = this.configService.get<string>('MEILI_HOST');
    const meiliKey = this.configService.get<string>('MEILI_MASTER_KEY');

    if (meiliHost && meiliHost.trim()) {
      this.meiliClient = new MeiliSearch({
        host: meiliHost.trim(),
        apiKey: meiliKey && !meiliKey.startsWith('change_me_') ? meiliKey : undefined,
      });
    } else {
      this.meiliClient = null;
    }
  }

  async onModuleInit(): Promise<void> {
    await this.ensureMeilisearchConfigured();
  }

  async ensureMeilisearchConfigured(): Promise<Index<MeilisearchArtworkDocument> | null> {
    if (!this.meiliClient) return null;

    try {
      const healthy = await this.isMeiliHealthy();
      if (!healthy) return null;

      const index = this.meiliClient.index<MeilisearchArtworkDocument>(ARTWORKS_INDEX);
      if (!this.meiliIndexConfigured) {
        await this.meiliClient
          .createIndex(ARTWORKS_INDEX, { primaryKey: 'artworkId' })
          .catch(() => {
            // Index may already exist.
          });

        await index.updateSettings({
          searchableAttributes: [
            'title',
            'artistName',
            'medium',
            'substrate',
            'tags',
            'allCategoryNames',
            'description',
          ],
          filterableAttributes: [
            'status',
            'pricingMode',
            'basePrice',
            'orientation',
            'widthCm',
            'heightCm',
            'dominantColors',
            'colorFamilies',
            'movementSlugs',
            'mediumSlugs',
            'subjectSlugs',
            'allCategorySlugs',
          ],
          sortableAttributes: ['createdAtTs', 'basePrice', 'widthCm', 'heightCm'],
          typoTolerance: {
            enabled: true,
            minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 },
          },
        });
        this.meiliIndexConfigured = true;
        this.logger.log('Meilisearch "artworks" index configured.');
      }

      return index;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Meilisearch configuration skipped (${message}); using Postgres fallback.`);
      return null;
    }
  }

  async syncArtworkById(artworkId: string): Promise<void> {
    const index = await this.ensureMeilisearchConfigured();
    if (!index) return;

    try {
      const row = (await this.prisma.artwork.findUnique({
        where: { artworkId },
        include: {
          artist: { select: { fullName: true } },
          artworkCategories: { include: { category: true } },
        },
      })) as HydratedArtworkRow | null;

      if (!row) {
        await index.deleteDocument(artworkId);
        return;
      }

      if (row.status === ArtworkStatus.ARCHIVED || row.status === ArtworkStatus.DRAFT) {
        await index.deleteDocument(artworkId);
        return;
      }

      const allCategories = await this.loadAllCategories();
      const doc = this.buildDocument(row, allCategories);
      await index.addDocuments([doc], { primaryKey: 'artworkId' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to sync artwork ${artworkId} to Meilisearch: ${message}`);
    }
  }

  async removeArtwork(artworkId: string): Promise<void> {
    const index = await this.ensureMeilisearchConfigured();
    if (!index) return;

    try {
      await index.deleteDocument(artworkId);
    } catch {
      // Ignore deletion errors when document does not exist.
    }
  }

  async searchCatalog(query: CatalogSearchQuery): Promise<CatalogSearchResponse> {
    const startedAt = Date.now();
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(48, Math.max(1, query.limit ?? 12));
    const allCategories = await this.loadAllCategories();
    const breadcrumbs = this.computeBreadcrumbs(query, allCategories);

    const index = await this.ensureMeilisearchConfigured();
    if (index) {
      try {
        const result = await this.searchViaMeilisearch(
          index,
          query,
          page,
          limit,
          allCategories,
          breadcrumbs,
          startedAt,
        );
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Meilisearch query fell back to PostgreSQL: ${message}`);
      }
    }

    return this.searchViaDatabaseFallback(
      query,
      page,
      limit,
      allCategories,
      breadcrumbs,
      startedAt,
    );
  }

  private async searchViaMeilisearch(
    index: Index<MeilisearchArtworkDocument>,
    query: CatalogSearchQuery,
    page: number,
    limit: number,
    allCategories: CategoryNode[],
    breadcrumbs: CatalogBreadcrumb[],
    startedAt: number,
  ): Promise<CatalogSearchResponse> {
    const filters: string[] = [
      `status IN [${PUBLIC_CATALOG_STATUSES.map((s) => `"${s}"`).join(', ')}]`,
    ];

    const movementSlug = this.resolveSlug(query.movement, allCategories);
    const mediumSlug = this.resolveSlug(query.mediumCategory, allCategories);
    const subjectSlug = this.resolveSlug(query.subject, allCategories);
    const genericSlug = this.resolveSlug(query.category, allCategories);

    if (movementSlug) filters.push(`movementSlugs = "${movementSlug}"`);
    if (mediumSlug) filters.push(`mediumSlugs = "${mediumSlug}"`);
    if (subjectSlug) filters.push(`subjectSlugs = "${subjectSlug}"`);
    if (genericSlug) filters.push(`allCategorySlugs = "${genericSlug}"`);
    if (query.orientation) filters.push(`orientation = "${query.orientation}"`);
    if (query.pricingMode) filters.push(`pricingMode = "${query.pricingMode}"`);

    if (query.color) {
      const cleaned = query.color.trim().toLowerCase();
      if (cleaned.startsWith('#')) {
        filters.push(`dominantColors = "${cleaned}"`);
      } else {
        filters.push(`colorFamilies = "${cleaned}"`);
      }
    }

    if (query.minPrice !== undefined) filters.push(`basePrice >= ${query.minPrice}`);
    if (query.maxPrice !== undefined) filters.push(`basePrice <= ${query.maxPrice}`);
    if (query.minWidthCm !== undefined) filters.push(`widthCm >= ${query.minWidthCm}`);
    if (query.maxWidthCm !== undefined) filters.push(`widthCm <= ${query.maxWidthCm}`);
    if (query.minHeightCm !== undefined) filters.push(`heightCm >= ${query.minHeightCm}`);
    if (query.maxHeightCm !== undefined) filters.push(`heightCm <= ${query.maxHeightCm}`);

    const sortClause =
      query.sort === 'price_asc'
        ? ['basePrice:asc']
        : query.sort === 'price_desc'
          ? ['basePrice:desc']
          : ['createdAtTs:desc'];

    const meiliRes = await index.search(query.q ?? '', {
      filter: filters.join(' AND '),
      sort: sortClause,
      limit,
      offset: (page - 1) * limit,
      facets: [
        'movementSlugs',
        'mediumSlugs',
        'subjectSlugs',
        'orientation',
        'pricingMode',
        'colorFamilies',
      ],
    });

    const categoryLabelBySlug = new Map(allCategories.map((c) => [c.slug, c.name]));
    const facetDist = meiliRes.facetDistribution ?? {};

    return {
      items: meiliRes.hits.map((hit) => this.documentToArtworkResponse(hit)),
      total: meiliRes.estimatedTotalHits ?? meiliRes.hits.length,
      page,
      limit,
      processingTimeMs: Math.max(1, meiliRes.processingTimeMs ?? Date.now() - startedAt),
      engine: 'meilisearch',
      facets: {
        movement: this.toFacetBuckets(facetDist.movementSlugs, categoryLabelBySlug),
        medium: this.toFacetBuckets(facetDist.mediumSlugs, categoryLabelBySlug),
        subject: this.toFacetBuckets(facetDist.subjectSlugs, categoryLabelBySlug),
        orientation: this.toFacetBuckets(facetDist.orientation),
        pricingMode: this.toFacetBuckets(facetDist.pricingMode),
        colorFamilies: this.toFacetBuckets(facetDist.colorFamilies),
      },
      breadcrumbs,
      categories: allCategories,
    };
  }

  private async searchViaDatabaseFallback(
    query: CatalogSearchQuery,
    page: number,
    limit: number,
    allCategories: CategoryNode[],
    breadcrumbs: CatalogBreadcrumb[],
    startedAt: number,
  ): Promise<CatalogSearchResponse> {
    const rows = (await this.prisma.artwork.findMany({
      where: {
        status: { in: PUBLIC_CATALOG_STATUSES },
      },
      include: {
        artist: { select: { fullName: true } },
        artworkCategories: { include: { category: true } },
      },
      orderBy: { createdAt: 'desc' },
    })) as HydratedArtworkRow[];

    const docs = rows.map((row) => this.buildDocument(row, allCategories));

    const movementSlug = this.resolveSlug(query.movement, allCategories);
    const mediumSlug = this.resolveSlug(query.mediumCategory, allCategories);
    const subjectSlug = this.resolveSlug(query.subject, allCategories);
    const genericSlug = this.resolveSlug(query.category, allCategories);
    const colorFilter = query.color?.trim().toLowerCase();

    const filtered = docs.filter((doc) => {
      if (movementSlug && !doc.movementSlugs.includes(movementSlug)) return false;
      if (mediumSlug && !doc.mediumSlugs.includes(mediumSlug)) return false;
      if (subjectSlug && !doc.subjectSlugs.includes(subjectSlug)) return false;
      if (genericSlug && !doc.allCategorySlugs.includes(genericSlug)) return false;
      if (query.orientation && doc.orientation !== query.orientation) return false;
      if (query.pricingMode && doc.pricingMode !== query.pricingMode) return false;

      if (colorFilter) {
        if (colorFilter.startsWith('#')) {
          if (!doc.dominantColors.some((c) => c.toLowerCase() === colorFilter)) return false;
        } else if (!doc.colorFamilies.includes(colorFilter)) {
          return false;
        }
      }

      if (query.minPrice !== undefined && doc.basePrice < query.minPrice) return false;
      if (query.maxPrice !== undefined && doc.basePrice > query.maxPrice) return false;
      if (query.minWidthCm !== undefined && doc.widthCm < query.minWidthCm) return false;
      if (query.maxWidthCm !== undefined && doc.widthCm > query.maxWidthCm) return false;
      if (query.minHeightCm !== undefined && doc.heightCm < query.minHeightCm) return false;
      if (query.maxHeightCm !== undefined && doc.heightCm > query.maxHeightCm) return false;

      if (query.q && query.q.trim()) {
        const matched = matchesTypoTolerantQuery(query.q, [
          doc.title,
          doc.artistName,
          doc.medium,
          doc.substrate,
          ...doc.tags,
          ...doc.allCategoryNames,
          doc.description,
        ]);
        if (!matched) return false;
      }

      return true;
    });

    filtered.sort((a, b) => {
      if (query.sort === 'price_asc') return a.basePrice - b.basePrice;
      if (query.sort === 'price_desc') return b.basePrice - a.basePrice;
      return b.createdAtTs - a.createdAtTs;
    });

    const categoryLabelBySlug = new Map(allCategories.map((c) => [c.slug, c.name]));
    const countMap = (extractor: (doc: MeilisearchArtworkDocument) => string[]) => {
      const counts = new Map<string, number>();
      for (const doc of filtered) {
        for (const val of new Set(extractor(doc))) {
          counts.set(val, (counts.get(val) ?? 0) + 1);
        }
      }
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([value, count]) => ({
          value,
          label: categoryLabelBySlug.get(value) ?? value,
          count,
        }));
    };

    const offset = (page - 1) * limit;
    const paged = filtered.slice(offset, offset + limit);

    return {
      items: paged.map((doc) => this.documentToArtworkResponse(doc)),
      total: filtered.length,
      page,
      limit,
      processingTimeMs: Math.max(1, Date.now() - startedAt),
      engine: 'postgres',
      facets: {
        movement: countMap((d) => d.movementSlugs),
        medium: countMap((d) => d.mediumSlugs),
        subject: countMap((d) => d.subjectSlugs),
        orientation: countMap((d) => [d.orientation]),
        pricingMode: countMap((d) => [d.pricingMode]),
        colorFamilies: countMap((d) => d.colorFamilies),
      },
      breadcrumbs,
      categories: allCategories,
    };
  }

  private buildDocument(
    row: HydratedArtworkRow,
    allCategories: CategoryNode[],
  ): MeilisearchArtworkDocument {
    const byId = new Map(allCategories.map((c) => [c.categoryId, c]));
    const assignedCategories = row.artworkCategories.map((link) => ({
      categoryId: link.category.categoryId,
      parentId: link.category.parentId,
      name: link.category.name,
      slug: link.category.slug,
      taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
      description: link.category.description,
      sortOrder: link.category.sortOrder,
    }));

    const movementSlugs = new Set<string>();
    const mediumSlugs = new Set<string>();
    const subjectSlugs = new Set<string>();
    const allCategorySlugs = new Set<string>();
    const allCategoryNames = new Set<string>();

    const collectAncestors = (startCategoryId: string) => {
      let current: CategoryNode | undefined = byId.get(startCategoryId);
      const visited = new Set<string>();
      while (current && !visited.has(current.categoryId)) {
        visited.add(current.categoryId);
        allCategorySlugs.add(current.slug);
        allCategoryNames.add(current.name);
        if (current.taxonomyAxis === TaxonomyAxis.MOVEMENT) movementSlugs.add(current.slug);
        if (current.taxonomyAxis === TaxonomyAxis.MEDIUM) mediumSlugs.add(current.slug);
        if (current.taxonomyAxis === TaxonomyAxis.SUBJECT) subjectSlugs.add(current.slug);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    };

    collectAncestors(row.categoryId);
    for (const cat of assignedCategories) {
      collectAncestors(cat.categoryId);
    }

    const colorFamilies = Array.from(
      new Set(row.dominantColors.map((hex) => classifyHexToPaletteFamily(hex))),
    );

    return {
      artworkId: row.artworkId,
      artistId: row.artistId,
      artistName: row.artist.fullName,
      categoryId: row.categoryId,
      title: row.title,
      slug: row.slug,
      description: row.description,
      medium: row.medium,
      substrate: row.substrate,
      dimensionsCm: row.dimensionsCm,
      widthCm: Number(row.widthCm.toString()),
      heightCm: Number(row.heightCm.toString()),
      depthCm: row.depthCm ? Number(row.depthCm.toString()) : null,
      orientation: row.orientation as ArtworkOrientation,
      dominantColors: row.dominantColors,
      colorFamilies,
      yearCreated: row.yearCreated,
      editionInfo: row.editionInfo,
      provenance: row.provenance,
      tags: row.tags,
      pricingMode: row.pricingMode as PricingMode,
      basePrice: Number(row.basePrice.toString()),
      reservePrice: row.reservePrice ? Number(row.reservePrice.toString()) : null,
      minBidIncrement: row.minBidIncrement ? Number(row.minBidIncrement.toString()) : null,
      currency: row.currency,
      status: row.status as ArtworkStatus,
      auctionStartAt: row.auctionStartAt ? row.auctionStartAt.toISOString() : null,
      auctionEndAt: row.auctionEndAt ? row.auctionEndAt.toISOString() : null,
      thumbnailKey: row.thumbnailKey,
      cardKey: row.cardKey,
      zoomPreviewKey: row.zoomPreviewKey,
      isWatermarked: row.isWatermarked,
      originalityApproved: row.originalityApproved,
      viewCount: row.viewCount,
      createdAt: row.createdAt.toISOString(),
      createdAtTs: row.createdAt.getTime(),
      movementSlugs: Array.from(movementSlugs),
      mediumSlugs: Array.from(mediumSlugs),
      subjectSlugs: Array.from(subjectSlugs),
      allCategorySlugs: Array.from(allCategorySlugs),
      allCategoryNames: Array.from(allCategoryNames),
      categories: assignedCategories,
    };
  }

  private documentToArtworkResponse(doc: MeilisearchArtworkDocument): ArtworkResponse {
    const ttlSeconds = 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const thumbWebpKey = doc.thumbnailKey
      ? doc.thumbnailKey.replace(/thumb\.avif$/, 'thumb.webp')
      : null;

    return {
      artworkId: doc.artworkId,
      artistId: doc.artistId,
      artistName: doc.artistName,
      categoryId: doc.categoryId,
      categories: doc.categories,
      title: doc.title,
      slug: doc.slug,
      description: doc.description,
      medium: doc.medium,
      substrate: doc.substrate,
      dimensionsCm: doc.dimensionsCm,
      widthCm: doc.widthCm,
      heightCm: doc.heightCm,
      depthCm: doc.depthCm,
      orientation: doc.orientation,
      dominantColors: doc.dominantColors,
      yearCreated: doc.yearCreated,
      editionInfo: doc.editionInfo,
      provenance: doc.provenance,
      tags: doc.tags,
      pricingMode: doc.pricingMode,
      basePrice: doc.basePrice,
      reservePrice: doc.reservePrice,
      minBidIncrement: doc.minBidIncrement,
      currency: doc.currency,
      status: doc.status,
      auctionStartAt: doc.auctionStartAt,
      auctionEndAt: doc.auctionEndAt,
      isWatermarked: doc.isWatermarked,
      originalityApproved: doc.originalityApproved,
      viewCount: doc.viewCount,
      media: {
        thumbnailAvifUrl: this.mediaStorage.signPreviewUrl(doc.thumbnailKey, ttlSeconds),
        thumbnailWebpUrl: this.mediaStorage.signPreviewUrl(thumbWebpKey, ttlSeconds),
        cardUrl: this.mediaStorage.signPreviewUrl(doc.cardKey, ttlSeconds),
        zoomPreviewUrl: this.mediaStorage.signPreviewUrl(doc.zoomPreviewKey, ttlSeconds),
        expiresAt,
      },
      createdAt: doc.createdAt,
    };
  }

  private async loadAllCategories(): Promise<CategoryNode[]> {
    const rows = await this.prisma.category.findMany({
      orderBy: [{ taxonomyAxis: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map((cat) => ({
      categoryId: cat.categoryId,
      parentId: cat.parentId,
      name: cat.name,
      slug: cat.slug,
      taxonomyAxis: cat.taxonomyAxis as TaxonomyAxis,
      description: cat.description,
      sortOrder: cat.sortOrder,
    }));
  }

  private resolveSlug(
    slugOrId: string | undefined,
    categories: CategoryNode[],
  ): string | undefined {
    if (!slugOrId || !slugOrId.trim()) return undefined;
    const normalized = slugOrId.trim();
    const matched = categories.find((c) => c.slug === normalized || c.categoryId === normalized);
    return matched ? matched.slug : normalized;
  }

  private computeBreadcrumbs(
    query: CatalogSearchQuery,
    categories: CategoryNode[],
  ): CatalogBreadcrumb[] {
    const targetSlug =
      this.resolveSlug(query.category, categories) ??
      this.resolveSlug(query.movement, categories) ??
      this.resolveSlug(query.mediumCategory, categories) ??
      this.resolveSlug(query.subject, categories);

    if (!targetSlug) return [];

    const byId = new Map(categories.map((c) => [c.categoryId, c]));
    let current = categories.find((c) => c.slug === targetSlug);
    const trail: CatalogBreadcrumb[] = [];
    const visited = new Set<string>();

    while (current && !visited.has(current.categoryId)) {
      visited.add(current.categoryId);
      trail.unshift({
        categoryId: current.categoryId,
        name: current.name,
        slug: current.slug,
        taxonomyAxis: current.taxonomyAxis,
      });
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }

    return trail;
  }

  private toFacetBuckets(
    dist: Record<string, number> | undefined,
    labelMap?: Map<string, string>,
  ): FacetBucket[] {
    if (!dist) return [];
    return Object.entries(dist)
      .sort((a, b) => b[1] - a[1])
      .map(([value, count]) => ({
        value,
        label: labelMap?.get(value) ?? value,
        count,
      }));
  }

  private async isMeiliHealthy(): Promise<boolean> {
    const meiliHost = this.configService.get<string>('MEILI_HOST');
    if (!meiliHost) return false;
    try {
      const response = await fetch(`${meiliHost.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(500),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
