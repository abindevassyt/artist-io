import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArtworkOrientation as PrismaOrientation,
  ArtworkStatus as PrismaArtworkStatus,
  PricingMode as PrismaPricingMode,
} from '@prisma/client';
import type {
  ArtistDashboardArtworkSummary,
  ArtistDashboardResponse,
  ArtworkResponse,
  AuthenticatedUser,
  CategoryNode,
} from '@art-gallery/shared';
import {
  ArtworkOrientation,
  ArtworkStatus,
  PricingMode,
  TaxonomyAxis,
  UserRole,
} from '@art-gallery/shared';
import { ImageProcessorService } from '../media/image-processor.service';
import { MediaStorageService } from '../media/media-storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../search/search.service';
import { CreateArtworkDto } from './dto/create-artwork.dto';
import { UpdateArtworkDto } from './dto/update-artwork.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ArtworksService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ImageProcessorService) private readonly imageProcessor: ImageProcessorService,
    @Inject(MediaStorageService) private readonly mediaStorage: MediaStorageService,
    @Inject(SearchService) private readonly searchService: SearchService,
  ) {}

  async createArtwork(
    artist: AuthenticatedUser,
    dto: CreateArtworkDto,
    file: Express.Multer.File | undefined,
  ): Promise<ArtworkResponse> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A high-resolution artwork image file is required.');
    }

    if (
      dto.pricingMode === PricingMode.VARIABLE &&
      dto.reservePrice !== undefined &&
      dto.reservePrice < dto.basePrice
    ) {
      throw new BadRequestException('Reserve price must be greater than or equal to base price.');
    }

    const uniqueCategoryIds = Array.from(new Set(dto.categoryIds));
    const primaryCategoryId = dto.primaryCategoryId ?? uniqueCategoryIds[0]!;
    if (!uniqueCategoryIds.includes(primaryCategoryId)) {
      uniqueCategoryIds.unshift(primaryCategoryId);
    }

    const categories = await this.prisma.category.findMany({
      where: { categoryId: { in: uniqueCategoryIds } },
    });

    if (categories.length !== uniqueCategoryIds.length) {
      throw new BadRequestException('One or more scientific category IDs do not exist.');
    }

    // 1. Run Sharp worker to validate lossless copy & generate WebP/AVIF + watermarked preview
    const processed = await this.imageProcessor.processArtworkImage(file.buffer, artist.fullName);

    const artworkId = randomUUID();
    const originalS3Key = `originals/${artist.userId}/${artworkId}/original.${processed.originalExtension}`;
    const thumbAvifKey = `previews/${artworkId}/thumb.avif`;
    const thumbWebpKey = `previews/${artworkId}/thumb.webp`;
    const cardWebpKey = `previews/${artworkId}/card.webp`;
    const zoomPreviewKey = `previews/${artworkId}/zoom-watermarked.webp`;

    // 2. Store private lossless original & edge preview derivatives
    await Promise.all([
      this.mediaStorage.storePrivateOriginal(
        originalS3Key,
        file.buffer,
        processed.originalContentType,
      ),
      this.mediaStorage.storePreviewDerivative(thumbAvifKey, processed.thumbAvif, 'image/avif'),
      this.mediaStorage.storePreviewDerivative(thumbWebpKey, processed.thumbWebp, 'image/webp'),
      this.mediaStorage.storePreviewDerivative(cardWebpKey, processed.cardWebp, 'image/webp'),
      this.mediaStorage.storePreviewDerivative(
        zoomPreviewKey,
        processed.zoomWatermarkedWebp,
        'image/webp',
      ),
    ]);

    const slug = `${this.slugify(dto.title)}-${artworkId.slice(0, 8)}`;
    const dimensionsCm = dto.depthCm
      ? `${dto.widthCm} x ${dto.heightCm} x ${dto.depthCm} cm`
      : `${dto.widthCm} x ${dto.heightCm} cm`;

    const dominantColors =
      dto.dominantColors && dto.dominantColors.length > 0
        ? dto.dominantColors
        : [processed.dominantHex];

    // 3. Persist normalized artwork metadata & multi-axial category links in PostgreSQL
    const created = await this.prisma.$transaction(async (tx) => {
      const artwork = await tx.artwork.create({
        data: {
          artworkId,
          artistId: artist.userId,
          categoryId: primaryCategoryId,
          title: dto.title.trim(),
          slug,
          description: dto.description.trim(),
          medium: dto.medium.trim(),
          substrate: dto.substrate.trim(),
          dimensionsCm,
          widthCm: dto.widthCm.toFixed(2),
          heightCm: dto.heightCm.toFixed(2),
          depthCm: dto.depthCm !== undefined ? dto.depthCm.toFixed(2) : null,
          orientation: processed.orientation as PrismaOrientation,
          dominantColors,
          yearCreated: dto.yearCreated,
          editionInfo: dto.editionInfo?.trim() || 'Unique Original',
          provenance: dto.provenance?.trim() || null,
          tags: (dto.tags ?? []).map((t) => t.toLowerCase()),
          pricingMode: dto.pricingMode as PrismaPricingMode,
          basePrice: dto.basePrice.toFixed(2),
          reservePrice: dto.reservePrice !== undefined ? dto.reservePrice.toFixed(2) : null,
          minBidIncrement:
            dto.minBidIncrement !== undefined ? dto.minBidIncrement.toFixed(2) : null,
          currency: (dto.currency ?? 'USD').toUpperCase(),
          status: PrismaArtworkStatus.PENDING_REVIEW,
          auctionStartAt: dto.auctionStartAt ? new Date(dto.auctionStartAt) : null,
          auctionEndAt: dto.auctionEndAt ? new Date(dto.auctionEndAt) : null,
          originalS3Key,
          thumbnailKey: thumbAvifKey,
          cardKey: cardWebpKey,
          zoomPreviewKey,
          isWatermarked: true,
          originalityApproved: false,
        },
        include: {
          artist: { select: { fullName: true } },
        },
      });

      await tx.artworkCategory.createMany({
        data: uniqueCategoryIds.map((catId) => ({
          artworkId,
          categoryId: catId,
        })),
      });

      return artwork;
    });

    await this.searchService.syncArtworkById(artworkId);

    return this.toArtworkResponse(
      created,
      categories.map((cat) => ({
        categoryId: cat.categoryId,
        parentId: cat.parentId,
        name: cat.name,
        slug: cat.slug,
        taxonomyAxis: cat.taxonomyAxis as TaxonomyAxis,
        description: cat.description,
        sortOrder: cat.sortOrder,
      })),
    );
  }

  async listArtistArtworks(artistId: string): Promise<ArtworkResponse[]> {
    const artworks = await this.prisma.artwork.findMany({
      where: { artistId },
      orderBy: { createdAt: 'desc' },
      include: {
        artist: { select: { fullName: true } },
        artworkCategories: {
          include: { category: true },
        },
      },
    });

    return artworks.map((art) =>
      this.toArtworkResponse(
        art,
        art.artworkCategories.map((link) => ({
          categoryId: link.category.categoryId,
          parentId: link.category.parentId,
          name: link.category.name,
          slug: link.category.slug,
          taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
          description: link.category.description,
          sortOrder: link.category.sortOrder,
        })),
      ),
    );
  }

  async getArtistDashboard(artistId: string): Promise<ArtistDashboardResponse> {
    const artworks = await this.prisma.artwork.findMany({
      where: { artistId },
      orderBy: { createdAt: 'desc' },
      include: {
        artist: { select: { fullName: true } },
        artworkCategories: {
          include: { category: true },
        },
        _count: {
          select: {
            galleryItems: true,
            bidsOffers: true,
          },
        },
      },
    });

    const statusBreakdown: Record<string, number> = {};
    let totalViews = 0;
    let totalSaves = 0;

    const summaries: ArtistDashboardArtworkSummary[] = artworks.map((art) => {
      const base = this.toArtworkResponse(
        art,
        art.artworkCategories.map((link) => ({
          categoryId: link.category.categoryId,
          parentId: link.category.parentId,
          name: link.category.name,
          slug: link.category.slug,
          taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
          description: link.category.description,
          sortOrder: link.category.sortOrder,
        })),
      );

      const saveCount = art._count?.galleryItems ?? 0;
      const activeBidOfferCount = art._count?.bidsOffers ?? 0;

      totalViews += base.viewCount;
      totalSaves += saveCount;
      statusBreakdown[base.status] = (statusBreakdown[base.status] ?? 0) + 1;

      return {
        ...base,
        saveCount,
        activeBidOfferCount,
      };
    });

    return {
      totalWorks: summaries.length,
      totalViews,
      totalSaves,
      statusBreakdown,
      artworks: summaries,
    };
  }

  async updateArtwork(
    artworkId: string,
    actor: AuthenticatedUser,
    dto: UpdateArtworkDto,
  ): Promise<ArtworkResponse> {
    const existing = await this.prisma.artwork.findUnique({
      where: { artworkId },
      select: { artistId: true, categoryId: true, pricingMode: true, basePrice: true },
    });

    if (!existing) {
      throw new NotFoundException('Artwork not found.');
    }

    if (actor.userId !== existing.artistId && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('You are not authorized to modify this artwork.');
    }

    if (dto.categoryIds) {
      const uniqueIds = Array.from(new Set(dto.categoryIds));
      const found = await this.prisma.category.findMany({
        where: { categoryId: { in: uniqueIds } },
        select: { categoryId: true },
      });
      if (found.length !== uniqueIds.length) {
        throw new BadRequestException('One or more scientific category IDs do not exist.');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.categoryIds) {
        const uniqueIds = Array.from(new Set(dto.categoryIds));
        await tx.artworkCategory.deleteMany({ where: { artworkId } });
        await tx.artworkCategory.createMany({
          data: uniqueIds.map((catId) => ({ artworkId, categoryId: catId })),
        });
      }

      return tx.artwork.update({
        where: { artworkId },
        data: {
          title: dto.title !== undefined ? dto.title.trim() : undefined,
          description: dto.description !== undefined ? dto.description.trim() : undefined,
          pricingMode: dto.pricingMode as PrismaPricingMode | undefined,
          basePrice: dto.basePrice !== undefined ? dto.basePrice.toFixed(2) : undefined,
          reservePrice: dto.reservePrice !== undefined ? dto.reservePrice.toFixed(2) : undefined,
          categoryId: dto.categoryIds?.[0] ?? undefined,
          tags: dto.tags !== undefined ? dto.tags.map((t) => t.toLowerCase()) : undefined,
        },
        include: {
          artist: { select: { fullName: true } },
          artworkCategories: { include: { category: true } },
        },
      });
    });

    await this.searchService.syncArtworkById(artworkId);

    return this.toArtworkResponse(
      updated,
      updated.artworkCategories.map((link) => ({
        categoryId: link.category.categoryId,
        parentId: link.category.parentId,
        name: link.category.name,
        slug: link.category.slug,
        taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
        description: link.category.description,
        sortOrder: link.category.sortOrder,
      })),
    );
  }

  async markArtworkStatus(artworkId: string, status: ArtworkStatus): Promise<void> {
    await this.prisma.artwork.update({
      where: { artworkId },
      data: { status: status as PrismaArtworkStatus },
    });
    await this.searchService.syncArtworkById(artworkId);
  }

  async getArtworkById(idOrSlug: string, viewer?: AuthenticatedUser): Promise<ArtworkResponse> {
    const whereClause = UUID_REGEX.test(idOrSlug) ? { artworkId: idOrSlug } : { slug: idOrSlug };

    const artwork = await this.prisma.artwork.findUnique({
      where: whereClause,
      include: {
        artist: { select: { fullName: true } },
        artworkCategories: {
          include: { category: true },
        },
      },
    });

    if (!artwork) {
      throw new NotFoundException('Artwork not found.');
    }

    const publicStatuses = new Set<string>([
      ArtworkStatus.AVAILABLE,
      ArtworkStatus.RESERVED,
      ArtworkStatus.IN_AUCTION,
      ArtworkStatus.SOLD,
    ]);

    const isOwnerOrAdmin =
      viewer && (viewer.userId === artwork.artistId || viewer.role === UserRole.ADMIN);

    if (!publicStatuses.has(artwork.status) && !isOwnerOrAdmin) {
      throw new ForbiddenException('This artwork is not yet publicly listed.');
    }

    if (publicStatuses.has(artwork.status)) {
      await this.prisma.artwork
        .update({
          where: { artworkId: artwork.artworkId },
          data: { viewCount: { increment: 1 } },
        })
        .catch(() => undefined);
    }

    return this.toArtworkResponse(
      artwork,
      artwork.artworkCategories.map((link) => ({
        categoryId: link.category.categoryId,
        parentId: link.category.parentId,
        name: link.category.name,
        slug: link.category.slug,
        taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
        description: link.category.description,
        sortOrder: link.category.sortOrder,
      })),
    );
  }

  private toArtworkResponse(
    artwork: {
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
    },
    categories: CategoryNode[],
  ): ArtworkResponse {
    const ttlSeconds = 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const thumbWebpKey = artwork.thumbnailKey
      ? artwork.thumbnailKey.replace(/thumb\.avif$/, 'thumb.webp')
      : null;

    return {
      artworkId: artwork.artworkId,
      artistId: artwork.artistId,
      artistName: artwork.artist.fullName,
      categoryId: artwork.categoryId,
      categories,
      title: artwork.title,
      slug: artwork.slug,
      description: artwork.description,
      medium: artwork.medium,
      substrate: artwork.substrate,
      dimensionsCm: artwork.dimensionsCm,
      widthCm: Number(artwork.widthCm.toString()),
      heightCm: Number(artwork.heightCm.toString()),
      depthCm: artwork.depthCm ? Number(artwork.depthCm.toString()) : null,
      orientation: artwork.orientation as ArtworkOrientation,
      dominantColors: artwork.dominantColors,
      yearCreated: artwork.yearCreated,
      editionInfo: artwork.editionInfo,
      provenance: artwork.provenance,
      tags: artwork.tags,
      pricingMode: artwork.pricingMode as PricingMode,
      basePrice: Number(artwork.basePrice.toString()),
      reservePrice: artwork.reservePrice ? Number(artwork.reservePrice.toString()) : null,
      minBidIncrement: artwork.minBidIncrement ? Number(artwork.minBidIncrement.toString()) : null,
      currency: artwork.currency,
      status: artwork.status as ArtworkStatus,
      auctionStartAt: artwork.auctionStartAt ? artwork.auctionStartAt.toISOString() : null,
      auctionEndAt: artwork.auctionEndAt ? artwork.auctionEndAt.toISOString() : null,
      isWatermarked: artwork.isWatermarked,
      originalityApproved: artwork.originalityApproved,
      viewCount: artwork.viewCount,
      media: {
        thumbnailAvifUrl: this.mediaStorage.signPreviewUrl(artwork.thumbnailKey, ttlSeconds),
        thumbnailWebpUrl: this.mediaStorage.signPreviewUrl(thumbWebpKey, ttlSeconds),
        cardUrl: this.mediaStorage.signPreviewUrl(artwork.cardKey, ttlSeconds),
        zoomPreviewUrl: this.mediaStorage.signPreviewUrl(artwork.zoomPreviewKey, ttlSeconds),
        expiresAt,
      },
      createdAt: artwork.createdAt.toISOString(),
    };
  }

  private slugify(text: string): string {
    return (
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'artwork'
    );
  }
}
