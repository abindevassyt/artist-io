import { randomBytes } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { GalleryVisibility as PrismaGalleryVisibility } from '@prisma/client';
import type {
  ArtworkResponse,
  CustomerGalleryResponse,
  GalleryItemResponse,
} from '@art-gallery/shared';
import {
  ArtworkOrientation,
  ArtworkStatus,
  GalleryVisibility,
  PricingMode,
  TaxonomyAxis,
} from '@art-gallery/shared';
import { MediaStorageService } from '../media/media-storage.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddGalleryItemDto,
  CreateGalleryDto,
  ReorderGalleryItemsDto,
  UpdateGalleryDto,
} from './dto/gallery.dto';

interface HydratedGalleryItem {
  galleryItemId: string;
  artworkId: string;
  sortOrder: number;
  notes: string | null;
  addedAt: Date;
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
  };
}

interface HydratedGallery {
  galleryId: string;
  customerId: string;
  galleryName: string;
  description: string | null;
  visibility: string;
  shareToken: string;
  createdAt: Date;
  updatedAt: Date;
  customer: { fullName: string };
  items: HydratedGalleryItem[];
}

const GALLERY_INCLUDE = {
  customer: { select: { fullName: true } },
  items: {
    orderBy: [{ sortOrder: 'asc' as const }, { addedAt: 'asc' as const }],
    include: {
      artwork: {
        include: {
          artist: { select: { fullName: true } },
          artworkCategories: { include: { category: true } },
        },
      },
    },
  },
};

@Injectable()
export class GalleriesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MediaStorageService) private readonly mediaStorage: MediaStorageService,
  ) {}

  async listCustomerGalleries(customerId: string): Promise<CustomerGalleryResponse[]> {
    const galleries = (await this.prisma.customerGallery.findMany({
      where: { customerId },
      orderBy: { updatedAt: 'desc' },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery[];

    return galleries.map((g) => this.toGalleryResponse(g));
  }

  async createGallery(customerId: string, dto: CreateGalleryDto): Promise<CustomerGalleryResponse> {
    const created = (await this.prisma.customerGallery.create({
      data: {
        customerId,
        galleryName: dto.galleryName.trim(),
        description: dto.description?.trim() || null,
        visibility: (dto.visibility ?? GalleryVisibility.PRIVATE) as PrismaGalleryVisibility,
        shareToken: randomBytes(16).toString('hex'),
      },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery;

    return this.toGalleryResponse(created);
  }

  async updateGallery(
    customerId: string,
    galleryId: string,
    dto: UpdateGalleryDto,
  ): Promise<CustomerGalleryResponse> {
    await this.assertGalleryOwnership(customerId, galleryId);

    const updated = (await this.prisma.customerGallery.update({
      where: { galleryId },
      data: {
        galleryName: dto.galleryName !== undefined ? dto.galleryName.trim() : undefined,
        description: dto.description !== undefined ? dto.description.trim() || null : undefined,
        visibility: dto.visibility as PrismaGalleryVisibility | undefined,
        shareToken: dto.regenerateShareToken ? randomBytes(16).toString('hex') : undefined,
      },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery;

    return this.toGalleryResponse(updated);
  }

  async deleteGallery(customerId: string, galleryId: string): Promise<{ deleted: boolean }> {
    await this.assertGalleryOwnership(customerId, galleryId);
    await this.prisma.customerGallery.delete({ where: { galleryId } });
    return { deleted: true };
  }

  async addItem(
    customerId: string,
    galleryId: string,
    dto: AddGalleryItemDto,
  ): Promise<CustomerGalleryResponse> {
    await this.assertGalleryOwnership(customerId, galleryId);

    const artwork = await this.prisma.artwork.findUnique({
      where: { artworkId: dto.artworkId },
      select: { artworkId: true },
    });
    if (!artwork) {
      throw new NotFoundException('Artwork not found.');
    }

    const existingItems = await this.prisma.galleryItem.findMany({
      where: { galleryId },
      select: { sortOrder: true, artworkId: true },
    });

    const maxSort = existingItems.reduce((max, item) => Math.max(max, item.sortOrder), 0);

    await this.prisma.galleryItem.upsert({
      where: {
        galleryId_artworkId: {
          galleryId,
          artworkId: dto.artworkId,
        },
      },
      update: {
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
      },
      create: {
        galleryId,
        artworkId: dto.artworkId,
        sortOrder: maxSort + 1,
        notes: dto.notes?.trim() || null,
      },
    });

    const refreshed = (await this.prisma.customerGallery.findUnique({
      where: { galleryId },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery;

    return this.toGalleryResponse(refreshed);
  }

  async removeItem(
    customerId: string,
    galleryId: string,
    artworkId: string,
  ): Promise<CustomerGalleryResponse> {
    await this.assertGalleryOwnership(customerId, galleryId);

    await this.prisma.galleryItem.deleteMany({
      where: { galleryId, artworkId },
    });

    const refreshed = (await this.prisma.customerGallery.findUnique({
      where: { galleryId },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery;

    return this.toGalleryResponse(refreshed);
  }

  async reorderItems(
    customerId: string,
    galleryId: string,
    dto: ReorderGalleryItemsDto,
  ): Promise<CustomerGalleryResponse> {
    await this.assertGalleryOwnership(customerId, galleryId);

    await this.prisma.$transaction(async (tx) => {
      for (let i = 0; i < dto.artworkIds.length; i++) {
        await tx.galleryItem.updateMany({
          where: { galleryId, artworkId: dto.artworkIds[i] },
          data: { sortOrder: i + 1 },
        });
      }
    });

    const refreshed = (await this.prisma.customerGallery.findUnique({
      where: { galleryId },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery;

    return this.toGalleryResponse(refreshed);
  }

  async getSharedGalleryByToken(shareToken: string): Promise<CustomerGalleryResponse> {
    const gallery = (await this.prisma.customerGallery.findUnique({
      where: { shareToken },
      include: GALLERY_INCLUDE,
    })) as unknown as HydratedGallery | null;

    if (!gallery) {
      throw new NotFoundException('Shared gallery not found.');
    }

    if (gallery.visibility !== GalleryVisibility.SHARED) {
      throw new ForbiddenException('This gallery is private and cannot be viewed publicly.');
    }

    return this.toGalleryResponse(gallery);
  }

  private async assertGalleryOwnership(customerId: string, galleryId: string): Promise<void> {
    const existing = await this.prisma.customerGallery.findUnique({
      where: { galleryId },
      select: { galleryId: true, customerId: true },
    });

    if (!existing) {
      throw new NotFoundException('Gallery not found.');
    }

    if (existing.customerId !== customerId) {
      throw new ForbiddenException('You do not own this personal gallery.');
    }
  }

  private toGalleryResponse(gallery: HydratedGallery): CustomerGalleryResponse {
    return {
      galleryId: gallery.galleryId,
      customerId: gallery.customerId,
      customerName: gallery.customer.fullName,
      galleryName: gallery.galleryName,
      description: gallery.description,
      visibility: gallery.visibility as GalleryVisibility,
      shareToken: gallery.shareToken,
      itemCount: gallery.items.length,
      items: gallery.items.map((item) => this.toGalleryItemResponse(item)),
      createdAt: gallery.createdAt.toISOString(),
      updatedAt: gallery.updatedAt.toISOString(),
    };
  }

  private toGalleryItemResponse(item: HydratedGalleryItem): GalleryItemResponse {
    const art = item.artwork;
    const ttlSeconds = 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const thumbWebpKey = art.thumbnailKey
      ? art.thumbnailKey.replace(/thumb\.avif$/, 'thumb.webp')
      : null;

    const artwork: ArtworkResponse = {
      artworkId: art.artworkId,
      artistId: art.artistId,
      artistName: art.artist.fullName,
      categoryId: art.categoryId,
      categories: art.artworkCategories.map((link) => ({
        categoryId: link.category.categoryId,
        parentId: link.category.parentId,
        name: link.category.name,
        slug: link.category.slug,
        taxonomyAxis: link.category.taxonomyAxis as TaxonomyAxis,
        description: link.category.description,
        sortOrder: link.category.sortOrder,
      })),
      title: art.title,
      slug: art.slug,
      description: art.description,
      medium: art.medium,
      substrate: art.substrate,
      dimensionsCm: art.dimensionsCm,
      widthCm: Number(art.widthCm.toString()),
      heightCm: Number(art.heightCm.toString()),
      depthCm: art.depthCm ? Number(art.depthCm.toString()) : null,
      orientation: art.orientation as ArtworkOrientation,
      dominantColors: art.dominantColors,
      yearCreated: art.yearCreated,
      editionInfo: art.editionInfo,
      provenance: art.provenance,
      tags: art.tags,
      pricingMode: art.pricingMode as PricingMode,
      basePrice: Number(art.basePrice.toString()),
      reservePrice: art.reservePrice ? Number(art.reservePrice.toString()) : null,
      minBidIncrement: art.minBidIncrement ? Number(art.minBidIncrement.toString()) : null,
      currency: art.currency,
      status: art.status as ArtworkStatus,
      auctionStartAt: art.auctionStartAt ? art.auctionStartAt.toISOString() : null,
      auctionEndAt: art.auctionEndAt ? art.auctionEndAt.toISOString() : null,
      isWatermarked: art.isWatermarked,
      originalityApproved: art.originalityApproved,
      viewCount: art.viewCount,
      media: {
        thumbnailAvifUrl: this.mediaStorage.signPreviewUrl(art.thumbnailKey, ttlSeconds),
        thumbnailWebpUrl: this.mediaStorage.signPreviewUrl(thumbWebpKey, ttlSeconds),
        cardUrl: this.mediaStorage.signPreviewUrl(art.cardKey, ttlSeconds),
        zoomPreviewUrl: this.mediaStorage.signPreviewUrl(art.zoomPreviewKey, ttlSeconds),
        expiresAt,
      },
      createdAt: art.createdAt.toISOString(),
    };

    return {
      galleryItemId: item.galleryItemId,
      artworkId: item.artworkId,
      sortOrder: item.sortOrder,
      notes: item.notes,
      addedAt: item.addedAt.toISOString(),
      artwork,
    };
  }
}
