import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ArtworkOrientation as PrismaOrientation,
  ArtworkStatus as PrismaArtworkStatus,
  GalleryVisibility as PrismaGalleryVisibility,
  KycStatus as PrismaKycStatus,
  PricingMode as PrismaPricingMode,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { ArtworksModule } from '../src/artworks/artworks.module';
import { AuthModule } from '../src/auth/auth.module';
import { GalleriesModule } from '../src/galleries/galleries.module';
import { MediaModule } from '../src/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SearchModule } from '../src/search/search.module';

class InMemoryGalleryPrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly galleries = new Map<string, Record<string, unknown>>();
  readonly galleryItems = new Map<string, Record<string, unknown>>();

  constructor() {
    const catId = randomUUID();
    this.categories.set(catId, {
      categoryId: catId,
      parentId: null,
      name: 'Oil on Canvas',
      slug: 'oil-on-canvas',
      taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
      description: null,
      sortOrder: 1,
    });
  }

  seedArtworksForArtist(artistId: string): string[] {
    const cat = Array.from(this.categories.values())[0]!;
    const a1 = randomUUID();
    const a2 = randomUUID();

    for (const [idx, id] of [a1, a2].entries()) {
      this.artworks.set(id, {
        artworkId: id,
        artistId,
        categoryId: cat.categoryId,
        title: `Study Work ${idx + 1}`,
        slug: `study-work-${idx + 1}`,
        description: 'Archival oil painting on Belgian linen.',
        medium: 'Oil',
        substrate: 'Belgian Linen',
        dimensionsCm: '100 x 80 cm',
        widthCm: '100.00',
        heightCm: '80.00',
        depthCm: '3.00',
        orientation: PrismaOrientation.LANDSCAPE,
        dominantColors: ['#1e3a8a'],
        yearCreated: 2026,
        editionInfo: 'Unique Original',
        provenance: 'Studio',
        tags: ['oil'],
        pricingMode: PrismaPricingMode.FIXED,
        basePrice: idx === 0 ? '1100.00' : '1500.00',
        reservePrice: null,
        minBidIncrement: null,
        currency: 'USD',
        status: PrismaArtworkStatus.AVAILABLE,
        auctionStartAt: null,
        auctionEndAt: null,
        thumbnailKey: null,
        cardKey: null,
        zoomPreviewKey: null,
        isWatermarked: true,
        originalityApproved: true,
        viewCount: idx === 0 ? 18 : 7,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    return [a1, a2];
  }

  private hydrateArtwork(art: Record<string, unknown>) {
    const artist = this.users.get(art.artistId as string);
    const cat = this.categories.get(art.categoryId as string);
    return {
      ...art,
      artist: { fullName: (artist?.fullName as string) ?? 'Artist' },
      artworkCategories: cat ? [{ category: cat }] : [],
    };
  }

  private hydrateGallery(gallery: Record<string, unknown>) {
    const customer = this.users.get(gallery.customerId as string);
    const items = Array.from(this.galleryItems.values())
      .filter((i) => i.galleryId === gallery.galleryId)
      .sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number))
      .map((i) => ({
        ...i,
        artwork: this.hydrateArtwork(this.artworks.get(i.artworkId as string)!),
      }));

    return {
      ...gallery,
      customer: { fullName: (customer?.fullName as string) ?? 'Collector' },
      items,
    };
  }

  user = {
    findUnique: async ({ where }: { where: { userId?: string; email?: string } }) => {
      if (where.userId) return this.users.get(where.userId) ?? null;
      if (where.email) {
        for (const u of this.users.values()) {
          if (u.email === where.email) return u;
        }
      }
      return null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const now = new Date();
      const record = {
        userId: randomUUID(),
        role: PrismaUserRole.CUSTOMER,
        kycStatus: PrismaKycStatus.PENDING,
        payoutAccountId: null,
        artistBio: null,
        portfolioUrls: [],
        avatarUrl: null,
        refreshTokenHash: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      this.users.set(record.userId as string, record);
      return record;
    },
    update: async ({
      where,
      data,
    }: {
      where: { userId: string };
      data: Record<string, unknown>;
    }) => {
      const existing = this.users.get(where.userId);
      if (!existing) throw new Error('User not found');
      const updated = { ...existing, ...data, updatedAt: new Date() };
      this.users.set(where.userId, updated);
      return updated;
    },
  };

  category = {
    findMany: async () => Array.from(this.categories.values()),
  };

  artwork = {
    findMany: async ({ where }: { where?: { artistId?: string } } = {}) => {
      const list = Array.from(this.artworks.values()).filter(
        (a) => !where?.artistId || a.artistId === where.artistId,
      );
      return list.map((art) => {
        const saveCount = Array.from(this.galleryItems.values()).filter(
          (i) => i.artworkId === art.artworkId,
        ).length;
        return {
          ...this.hydrateArtwork(art),
          _count: { galleryItems: saveCount, bidsOffers: 0 },
        };
      });
    },
    findUnique: async ({ where }: { where: { artworkId?: string } }) => {
      if (!where.artworkId) return null;
      const art = this.artworks.get(where.artworkId);
      return art ? this.hydrateArtwork(art) : null;
    },
    update: async ({
      where,
      data,
    }: {
      where: { artworkId: string };
      data: Record<string, unknown>;
    }) => {
      const existing = this.artworks.get(where.artworkId);
      if (!existing) throw new Error('Artwork not found');
      const updated = {
        ...existing,
        ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
        updatedAt: new Date(),
      };
      this.artworks.set(where.artworkId, updated);
      return this.hydrateArtwork(updated);
    },
  };

  customerGallery = {
    findMany: async ({ where }: { where: { customerId: string } }) => {
      return Array.from(this.galleries.values())
        .filter((g) => g.customerId === where.customerId)
        .map((g) => this.hydrateGallery(g));
    },
    findUnique: async ({ where }: { where: { galleryId?: string; shareToken?: string } }) => {
      const found = Array.from(this.galleries.values()).find(
        (g) =>
          (where.galleryId && g.galleryId === where.galleryId) ||
          (where.shareToken && g.shareToken === where.shareToken),
      );
      return found ? this.hydrateGallery(found) : null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const now = new Date();
      const record = {
        galleryId: randomUUID(),
        visibility: PrismaGalleryVisibility.PRIVATE,
        description: null,
        ...data,
        createdAt: now,
        updatedAt: now,
      };
      this.galleries.set(record.galleryId as string, record);
      return this.hydrateGallery(record);
    },
    update: async ({
      where,
      data,
    }: {
      where: { galleryId: string };
      data: Record<string, unknown>;
    }) => {
      const existing = this.galleries.get(where.galleryId);
      if (!existing) throw new Error('Gallery not found');
      const updated = {
        ...existing,
        ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
        updatedAt: new Date(),
      };
      this.galleries.set(where.galleryId, updated);
      return this.hydrateGallery(updated);
    },
    delete: async ({ where }: { where: { galleryId: string } }) => {
      this.galleries.delete(where.galleryId);
    },
  };

  galleryItem = {
    findMany: async ({ where }: { where: { galleryId: string } }) => {
      return Array.from(this.galleryItems.values()).filter((i) => i.galleryId === where.galleryId);
    },
    upsert: async ({
      where,
      create,
      update,
    }: {
      where: { galleryId_artworkId: { galleryId: string; artworkId: string } };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }) => {
      const key = `${where.galleryId_artworkId.galleryId}:${where.galleryId_artworkId.artworkId}`;
      const existing = this.galleryItems.get(key);
      if (existing) {
        const merged = {
          ...existing,
          ...Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)),
        };
        this.galleryItems.set(key, merged);
        return merged;
      }
      const created = {
        galleryItemId: randomUUID(),
        addedAt: new Date(),
        ...create,
      };
      this.galleryItems.set(key, created);
      return created;
    },
    deleteMany: async ({ where }: { where: { galleryId: string; artworkId: string } }) => {
      const key = `${where.galleryId}:${where.artworkId}`;
      const existed = this.galleryItems.delete(key);
      return { count: existed ? 1 : 0 };
    },
  };

  $transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const tx = {
      artwork: this.artwork,
      galleryItem: {
        updateMany: async ({
          where,
          data,
        }: {
          where: { galleryId: string; artworkId: string };
          data: { sortOrder: number };
        }) => {
          const key = `${where.galleryId}:${where.artworkId}`;
          const item = this.galleryItems.get(key);
          if (item) {
            item.sortOrder = data.sortOrder;
            return { count: 1 };
          }
          return { count: 0 };
        },
      },
    };
    return fn(tx);
  };
}

describe('Customer "My Gallery" Curation & Artist Dashboard', () => {
  let app: INestApplication;
  let prismaMock: InMemoryGalleryPrismaService;
  let customerToken = '';
  let artistToken = '';
  let artworkIds: string[] = [];

  before(async () => {
    prismaMock = new InMemoryGalleryPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-galleries-dashboard',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-galleries-dashboard',
            }),
          ],
        }),
        PrismaModule,
        MediaModule,
        SearchModule,
        AuthModule,
        ArtworksModule,
        GalleriesModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();

    const artistRes = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Elena Vance',
        email: 'elena.dash@studio.art',
        password: 'ArtistPassword123!',
        artistBio: 'Contemporary oil painter working on coastal atmospheric studies.',
        portfolioUrls: ['https://elenavance.example.com'],
      })
      .expect(201);
    artistToken = artistRes.body.accessToken as string;
    artworkIds = prismaMock.seedArtworksForArtist(artistRes.body.user.userId as string);

    const customerRes = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Claire Dubois',
        email: 'claire.gallery@collector.art',
        password: 'CollectorPassword123!',
      })
      .expect(201);
    customerToken = customerRes.body.accessToken as string;
  });

  after(async () => {
    await app.close();
  });

  it('allows customers to create themed galleries, save/reorder items, and share without login', async () => {
    const livingRoomRes = await request(app.getHttpServer())
      .post('/api/galleries')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ galleryName: 'Living Room' })
      .expect(201);

    assert.equal(livingRoomRes.body.visibility, 'PRIVATE');
    const galleryId = livingRoomRes.body.galleryId as string;
    const shareToken = livingRoomRes.body.shareToken as string;

    await request(app.getHttpServer())
      .post('/api/galleries')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ galleryName: 'Minimalist Studies' })
      .expect(201);

    // Add two artworks and verify order
    await request(app.getHttpServer())
      .post(`/api/galleries/${galleryId}/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ artworkId: artworkIds[0] })
      .expect(201);

    const addedSecond = await request(app.getHttpServer())
      .post(`/api/galleries/${galleryId}/items`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ artworkId: artworkIds[1] })
      .expect(201);

    assert.equal(addedSecond.body.itemCount, 2);
    assert.equal(addedSecond.body.items[0].artworkId, artworkIds[0]);

    // Reorder items
    const reordered = await request(app.getHttpServer())
      .patch(`/api/galleries/${galleryId}/reorder`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ artworkIds: [artworkIds[1], artworkIds[0]] })
      .expect(200);

    assert.equal(reordered.body.items[0].artworkId, artworkIds[1]);

    // Private gallery share link must reject anonymous access with 403
    await request(app.getHttpServer()).get(`/api/galleries/shared/${shareToken}`).expect(403);

    // Toggle visibility to SHARED and confirm anonymous access succeeds without login
    await request(app.getHttpServer())
      .patch(`/api/galleries/${galleryId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ visibility: 'SHARED' })
      .expect(200);

    const publicRes = await request(app.getHttpServer())
      .get(`/api/galleries/shared/${shareToken}`)
      .expect(200);

    assert.equal(publicRes.body.galleryName, 'Living Room');
    assert.equal(publicRes.body.itemCount, 2);
  });

  it('displays Artist Dashboard view/save metrics and allows quick-edit while enforcing RBAC', async () => {
    await request(app.getHttpServer())
      .get('/api/artworks/dashboard/summary')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const dashRes = await request(app.getHttpServer())
      .get('/api/artworks/dashboard/summary')
      .set('Authorization', `Bearer ${artistToken}`)
      .expect(200);

    assert.equal(dashRes.body.totalWorks, 2);
    assert.equal(dashRes.body.totalViews, 25);
    assert.equal(dashRes.body.totalSaves, 2);

    const edited = await request(app.getHttpServer())
      .patch(`/api/artworks/${artworkIds[0]}`)
      .set('Authorization', `Bearer ${artistToken}`)
      .send({ title: 'Study Work 1 (Gallery Edition)', basePrice: 1350 })
      .expect(200);

    assert.equal(edited.body.title, 'Study Work 1 (Gallery Edition)');
    assert.equal(edited.body.basePrice, 1350);
  });
});
