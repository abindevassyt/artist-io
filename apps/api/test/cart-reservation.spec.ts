import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ArtworkOrientation as PrismaOrientation,
  ArtworkStatus as PrismaArtworkStatus,
  KycStatus as PrismaKycStatus,
  OrderStatus as PrismaOrderStatus,
  PricingMode as PrismaPricingMode,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { ArtworksModule } from '../src/artworks/artworks.module';
import { AuthModule } from '../src/auth/auth.module';
import { CommerceModule } from '../src/commerce/commerce.module';
import { CommerceService } from '../src/commerce/commerce.service';
import { MediaModule } from '../src/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisModule } from '../src/redis/redis.module';
import { SearchModule } from '../src/search/search.module';

class InMemoryCommercePrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly addresses = new Map<string, Record<string, unknown>>();
  readonly cartItems = new Map<string, Record<string, unknown>>();
  readonly orders = new Map<string, Record<string, unknown>>();
  readonly platformSettings = new Map<string, { key: string; value: string }>([
    [
      'default_platform_commission_percent',
      { key: 'default_platform_commission_percent', value: '15.00' },
    ],
    ['checkout_lock_ttl_seconds', { key: 'checkout_lock_ttl_seconds', value: '900' }],
  ]);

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
      commissionRatePercent: null,
    });
  }

  seedArtworks(): { uniqueFixedId: string; secondArtistFixedId: string; variableId: string } {
    const cat = Array.from(this.categories.values())[0]!;
    const artist1 = randomUUID();
    const artist2 = randomUUID();
    this.users.set(artist1, {
      userId: artist1,
      fullName: 'Elena Vance',
      role: PrismaUserRole.ARTIST,
      kycStatus: PrismaKycStatus.APPROVED,
    });
    this.users.set(artist2, {
      userId: artist2,
      fullName: 'Arjun Mehta',
      role: PrismaUserRole.ARTIST,
      kycStatus: PrismaKycStatus.APPROVED,
    });

    const uniqueFixedId = randomUUID();
    const secondArtistFixedId = randomUUID();
    const variableId = randomUUID();

    const makeArtwork = (
      artworkId: string,
      artistId: string,
      title: string,
      pricingMode: PrismaPricingMode,
      status: PrismaArtworkStatus,
      basePrice: string,
    ) => ({
      artworkId,
      artistId,
      categoryId: cat.categoryId,
      title,
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      description: 'Archival studio work.',
      medium: 'Oil',
      substrate: 'Linen',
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
      pricingMode,
      basePrice,
      reservePrice: null,
      minBidIncrement: null,
      currency: 'USD',
      status,
      auctionStartAt: null,
      auctionEndAt: null,
      thumbnailKey: null,
      cardKey: null,
      zoomPreviewKey: null,
      isWatermarked: true,
      originalityApproved: true,
      viewCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    this.artworks.set(
      uniqueFixedId,
      makeArtwork(
        uniqueFixedId,
        artist1,
        'Monsoon Horizon Unique',
        PrismaPricingMode.FIXED,
        PrismaArtworkStatus.AVAILABLE,
        '1000.00',
      ),
    );
    this.artworks.set(
      secondArtistFixedId,
      makeArtwork(
        secondArtistFixedId,
        artist2,
        'Geometric Bronze Study',
        PrismaPricingMode.FIXED,
        PrismaArtworkStatus.AVAILABLE,
        '500.00',
      ),
    );
    this.artworks.set(
      variableId,
      makeArtwork(
        variableId,
        artist1,
        'Auction Piece',
        PrismaPricingMode.VARIABLE,
        PrismaArtworkStatus.IN_AUCTION,
        '1400.00',
      ),
    );

    return { uniqueFixedId, secondArtistFixedId, variableId };
  }

  private hydrateArtwork(art: Record<string, unknown>) {
    const artist = this.users.get(art.artistId as string);
    const cat = this.categories.get(art.categoryId as string);
    return {
      ...art,
      artist: { fullName: (artist?.fullName as string) ?? 'Artist' },
      primaryCategory: cat ?? null,
      artworkCategories: cat ? [{ category: cat }] : [],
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
        kycStatus: PrismaKycStatus.APPROVED,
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

  platformSetting = {
    findUnique: async ({ where }: { where: { key: string } }) =>
      this.platformSettings.get(where.key) ?? null,
  };

  address = {
    findMany: async ({ where }: { where: { userId: string } }) =>
      Array.from(this.addresses.values()).filter((a) => a.userId === where.userId),
    count: async ({ where }: { where: { userId: string } }) =>
      Array.from(this.addresses.values()).filter((a) => a.userId === where.userId).length,
    findUnique: async ({ where }: { where: { addressId: string } }) =>
      this.addresses.get(where.addressId) ?? null,
    delete: async ({ where }: { where: { addressId: string } }) => {
      this.addresses.delete(where.addressId);
    },
  };

  artwork = {
    findUnique: async ({ where }: { where: { artworkId?: string } }) => {
      if (!where.artworkId) return null;
      const art = this.artworks.get(where.artworkId);
      return art ? this.hydrateArtwork(art) : null;
    },
  };

  cartItem = {
    findMany: async ({
      where,
    }: {
      where: { customerId: string; artworkId?: { in: string[] } };
    }) => {
      const allow = where.artworkId?.in ? new Set(where.artworkId.in) : null;
      return Array.from(this.cartItems.values())
        .filter(
          (i) => i.customerId === where.customerId && (!allow || allow.has(i.artworkId as string)),
        )
        .map((i) => ({
          ...i,
          artwork: this.hydrateArtwork(this.artworks.get(i.artworkId as string)!),
        }));
    },
    upsert: async ({
      where,
      create,
      update,
    }: {
      where: { customerId_artworkId: { customerId: string; artworkId: string } };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }) => {
      const key = `${where.customerId_artworkId.customerId}:${where.customerId_artworkId.artworkId}`;
      const existing = this.cartItems.get(key);
      if (existing) {
        const merged = {
          ...existing,
          ...Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)),
        };
        this.cartItems.set(key, merged);
        return merged;
      }
      const created = {
        cartItemId: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...create,
      };
      this.cartItems.set(key, created);
      return created;
    },
    updateMany: async ({
      where,
      data,
    }: {
      where: { customerId: string; artworkId: string };
      data: Record<string, unknown>;
    }) => {
      const key = `${where.customerId}:${where.artworkId}`;
      const existing = this.cartItems.get(key);
      if (!existing) return { count: 0 };
      this.cartItems.set(key, {
        ...existing,
        ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
      });
      return { count: 1 };
    },
    deleteMany: async ({
      where,
    }: {
      where: { customerId: string; artworkId: string | { in: string[] } };
    }) => {
      let count = 0;
      const ids = typeof where.artworkId === 'string' ? [where.artworkId] : where.artworkId.in;
      for (const id of ids) {
        if (this.cartItems.delete(`${where.customerId}:${id}`)) count += 1;
      }
      return { count };
    },
  };

  order = {
    findMany: async ({
      where,
    }: {
      where: {
        customerId?: string;
        orderStatus?: PrismaOrderStatus;
        reservationExpiresAt?: { lte: Date };
      };
    }) => {
      return Array.from(this.orders.values()).filter((o) => {
        if (where.customerId && o.customerId !== where.customerId) return false;
        if (where.orderStatus && o.orderStatus !== where.orderStatus) return false;
        if (
          where.reservationExpiresAt?.lte &&
          (!(o.reservationExpiresAt instanceof Date) ||
            o.reservationExpiresAt > where.reservationExpiresAt.lte)
        ) {
          return false;
        }
        return true;
      });
    },
    findUnique: async ({ where }: { where: { orderId: string } }) =>
      this.orders.get(where.orderId) ?? null,
  };

  $transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const tx = {
      address: {
        updateMany: async ({
          where,
          data,
        }: {
          where: { userId: string };
          data: { isDefault: boolean };
        }) => {
          for (const addr of this.addresses.values()) {
            if (addr.userId === where.userId) addr.isDefault = data.isDefault;
          }
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const record = { addressId: randomUUID(), ...data };
          this.addresses.set(record.addressId as string, record);
          return record;
        },
      },
      artwork: {
        updateMany: async ({
          where,
          data,
        }: {
          where: {
            artworkId: string;
            status: PrismaArtworkStatus;
            pricingMode?: PrismaPricingMode;
          };
          data: { status: PrismaArtworkStatus };
        }) => {
          const art = this.artworks.get(where.artworkId);
          if (!art || art.status !== where.status) return { count: 0 };
          if (where.pricingMode && art.pricingMode !== where.pricingMode) return { count: 0 };
          art.status = data.status;
          return { count: 1 };
        },
      },
      order: {
        create: async ({
          data,
        }: {
          data: Record<string, unknown> & { items: { create: Array<Record<string, unknown>> } };
        }) => {
          const orderId = randomUUID();
          const items = data.items.create.map((item) => {
            const art = this.artworks.get(item.artworkId as string)!;
            const artist = this.users.get(item.artistId as string);
            return {
              orderItemId: randomUUID(),
              orderId,
              ...item,
              artwork: { title: art.title, slug: art.slug },
              artist: { fullName: (artist?.fullName as string) ?? 'Artist' },
            };
          });
          const record = {
            ...data,
            orderId,
            createdAt: new Date(),
            items,
          };
          this.orders.set(orderId, record);
          return record;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { orderId: string; orderStatus: PrismaOrderStatus };
          data: { orderStatus: PrismaOrderStatus };
        }) => {
          const order = this.orders.get(where.orderId);
          if (!order || order.orderStatus !== where.orderStatus) return { count: 0 };
          order.orderStatus = data.orderStatus;
          return { count: 1 };
        },
        findUnique: async ({ where }: { where: { orderId: string } }) =>
          this.orders.get(where.orderId) ?? null,
      },
      cartItem: this.cartItem,
    };
    return fn(tx);
  };
}

describe('Fixed-Price Cart, Dynamic Shipping & Atomic 15-Minute Checkout Locks', () => {
  let app: INestApplication;
  let prismaMock: InMemoryCommercePrismaService;
  let commerceService: CommerceService;
  let buyer1Token = '';
  let buyer2Token = '';
  let artworkIds: { uniqueFixedId: string; secondArtistFixedId: string; variableId: string };

  before(async () => {
    prismaMock = new InMemoryCommercePrismaService();
    artworkIds = prismaMock.seedArtworks();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-cart-reservation',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-cart-reservation',
            }),
          ],
        }),
        PrismaModule,
        RedisModule,
        MediaModule,
        SearchModule,
        AuthModule,
        ArtworksModule,
        CommerceModule,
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

    commerceService = moduleRef.get(CommerceService);

    const b1 = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Buyer One',
        email: 'buyer1@collector.art',
        password: 'BuyerPassword123!',
      })
      .expect(201);
    buyer1Token = b1.body.accessToken as string;

    const b2 = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Buyer Two',
        email: 'buyer2@collector.art',
        password: 'BuyerPassword123!',
      })
      .expect(201);
    buyer2Token = b2.body.accessToken as string;

    await request(app.getHttpServer())
      .post('/api/addresses')
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({
        recipientName: 'Buyer One',
        line1: '100 Gallery Way',
        city: 'New York',
        state: 'NY',
        postalCode: '10013',
        countryCode: 'US',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/addresses')
      .set('Authorization', `Bearer ${buyer2Token}`)
      .send({
        recipientName: 'Buyer Two',
        line1: '200 Museum Ave',
        city: 'Chicago',
        state: 'IL',
        postalCode: '60601',
        countryCode: 'US',
      })
      .expect(201);
  });

  after(async () => {
    await app.close();
  });

  it('supports multi-artist cart, framing/crating add-ons, and rejects variable-price works', async () => {
    await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({ artworkId: artworkIds.variableId })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({
        artworkId: artworkIds.uniqueFixedId,
        includeFraming: true,
        includeCrating: true,
      })
      .expect(201);

    const cartRes = await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${buyer1Token}`)
      .send({
        artworkId: artworkIds.secondArtistFixedId,
      })
      .expect(201);

    assert.equal(cartRes.body.items.length, 2);
    assert.equal(cartRes.body.artistCount, 2);
    assert.equal(cartRes.body.subtotalAmount, 1500);
    assert.ok(cartRes.body.framingCratingFee > 0);
    assert.equal(cartRes.body.shippingEstimate.multiArtistHandlingFee, 35);
    assert.ok(cartRes.body.totalAmount > cartRes.body.subtotalAmount);

    // Clean up second item so concurrent checkout focuses on the contested unique artwork
    await request(app.getHttpServer())
      .delete(`/api/cart/items/${artworkIds.secondArtistFixedId}`)
      .set('Authorization', `Bearer ${buyer1Token}`)
      .expect(200);
  });

  it('allows only one buyer to proceed during concurrent checkout while rejecting the second with 409', async () => {
    await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${buyer2Token}`)
      .send({ artworkId: artworkIds.uniqueFixedId })
      .expect(201);

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/orders/checkout')
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({}),
      request(app.getHttpServer())
        .post('/api/orders/checkout')
        .set('Authorization', `Bearer ${buyer2Token}`)
        .send({}),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const winningRes = res1.status === 201 ? res1 : res2;
    assert.equal(winningRes.body.orderStatus, 'PENDING_PAYMENT');
    assert.ok(winningRes.body.reservationExpiresAt);

    const artworkRecord = prismaMock.artworks.get(artworkIds.uniqueFixedId)!;
    assert.equal(artworkRecord.status, PrismaArtworkStatus.RESERVED);
  });

  it('automatically releases expired reservation locks and restores artwork availability', async () => {
    const orderId = Array.from(prismaMock.orders.keys())[0]!;
    const order = prismaMock.orders.get(orderId)!;
    // Simulate 15-minute payment expiration
    order.reservationExpiresAt = new Date(Date.now() - 1000);

    const releasedCount = await commerceService.releaseExpiredReservations();
    assert.equal(releasedCount, 1);
    assert.equal(order.orderStatus, PrismaOrderStatus.CANCELLED);

    const artworkRecord = prismaMock.artworks.get(artworkIds.uniqueFixedId)!;
    assert.equal(artworkRecord.status, PrismaArtworkStatus.AVAILABLE);

    // Now the waiting second buyer can check out cleanly
    const retryRes = await request(app.getHttpServer())
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${buyer2Token}`)
      .send({})
      .expect(201);

    assert.equal(retryRes.body.orderStatus, 'PENDING_PAYMENT');
  });
});
