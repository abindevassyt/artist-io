import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ArtworkOrientation as PrismaOrientation,
  ArtworkStatus as PrismaArtworkStatus,
  BidOfferStatus as PrismaBidOfferStatus,
  BidOfferType as PrismaBidOfferType,
  KycStatus as PrismaKycStatus,
  OrderStatus as PrismaOrderStatus,
  PricingMode as PrismaPricingMode,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import { io as ioClient, Socket } from 'socket.io-client';
import request from 'supertest';
import { ArtworksModule } from '../src/artworks/artworks.module';
import { AuthModule } from '../src/auth/auth.module';
import { BiddingModule } from '../src/bidding/bidding.module';
import { CommerceModule } from '../src/commerce/commerce.module';
import { MediaModule } from '../src/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisModule } from '../src/redis/redis.module';
import { SearchModule } from '../src/search/search.module';

class InMemoryBiddingPrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly bidsOffers = new Map<string, Record<string, unknown>>();
  readonly addresses = new Map<string, Record<string, unknown>>();
  readonly orders = new Map<string, Record<string, unknown>>();
  readonly platformSettings = new Map<string, { key: string; value: string }>([
    [
      'default_platform_commission_percent',
      { key: 'default_platform_commission_percent', value: '15.00' },
    ],
    ['auction_anti_sniping_seconds', { key: 'auction_anti_sniping_seconds', value: '120' }],
  ]);

  constructor() {
    const catId = randomUUID();
    this.categories.set(catId, {
      categoryId: catId,
      parentId: null,
      name: 'Acrylic on Linen',
      slug: 'acrylic-on-linen',
      taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
      description: null,
      sortOrder: 1,
      commissionRatePercent: null,
    });
  }

  seedVariableArtworks(artistId: string): { auctionArtworkId: string; offerArtworkId: string } {
    const cat = Array.from(this.categories.values())[0]!;
    const auctionArtworkId = randomUUID();
    const offerArtworkId = randomUUID();

    this.artworks.set(auctionArtworkId, {
      artworkId: auctionArtworkId,
      artistId,
      categoryId: cat.categoryId,
      title: 'Ochre Equilibrium Live Lot',
      slug: 'ochre-equilibrium-live-lot',
      description: 'Live auction piece with hidden reserve.',
      medium: 'Acrylic',
      substrate: 'Linen',
      dimensionsCm: '100 x 80 cm',
      widthCm: '100.00',
      heightCm: '80.00',
      depthCm: '3.00',
      orientation: PrismaOrientation.PORTRAIT,
      dominantColors: ['#b45309'],
      yearCreated: 2026,
      editionInfo: 'Unique Original',
      provenance: 'Studio',
      tags: ['auction'],
      pricingMode: PrismaPricingMode.VARIABLE,
      basePrice: '1400.00',
      reservePrice: '1600.00',
      minBidIncrement: '100.00',
      currency: 'USD',
      status: PrismaArtworkStatus.IN_AUCTION,
      auctionStartAt: new Date(Date.now() - 3600_000),
      auctionEndAt: new Date(Date.now() + 45_000), // 45s left -> triggers 2-min anti-sniping!
      thumbnailKey: null,
      cardKey: null,
      zoomPreviewKey: null,
      isWatermarked: true,
      originalityApproved: true,
      viewCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    this.artworks.set(offerArtworkId, {
      artworkId: offerArtworkId,
      artistId,
      categoryId: cat.categoryId,
      title: 'Negotiable Bronze Study',
      slug: 'negotiable-bronze-study',
      description: 'Open for Make an Offer negotiation.',
      medium: 'Bronze',
      substrate: 'Patina',
      dimensionsCm: '45 x 30 cm',
      widthCm: '45.00',
      heightCm: '30.00',
      depthCm: '20.00',
      orientation: PrismaOrientation.SQUARE,
      dominantColors: ['#78350f'],
      yearCreated: 2026,
      editionInfo: 'Unique Cast',
      provenance: 'Studio',
      tags: ['bronze'],
      pricingMode: PrismaPricingMode.VARIABLE,
      basePrice: '1600.00',
      reservePrice: null,
      minBidIncrement: '50.00',
      currency: 'USD',
      status: PrismaArtworkStatus.AVAILABLE,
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

    return { auctionArtworkId, offerArtworkId };
  }

  private hydrateBid(row: Record<string, unknown>) {
    const customer = this.users.get(row.customerId as string);
    const art = this.artworks.get(row.artworkId as string);
    return {
      ...row,
      customer: { fullName: (customer?.fullName as string) ?? 'Collector' },
      artwork: art
        ? {
            artworkId: art.artworkId,
            artistId: art.artistId,
            title: art.title,
            slug: art.slug,
            status: art.status,
            basePrice: art.basePrice,
            currency: art.currency,
          }
        : undefined,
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

  platformSetting = {
    findUnique: async ({ where }: { where: { key: string } }) =>
      this.platformSettings.get(where.key) ?? null,
  };

  address = {
    findFirst: async ({ where }: { where: { userId: string } }) =>
      Array.from(this.addresses.values()).find((a) => a.userId === where.userId) ?? null,
  };

  artwork = {
    findUnique: async ({
      where,
      include,
    }: {
      where: { artworkId: string };
      include?: Record<string, unknown>;
    }) => {
      const art = this.artworks.get(where.artworkId);
      if (!art) return null;
      const cat = this.categories.get(art.categoryId as string);
      const artist = this.users.get(art.artistId as string);
      let bids: Array<Record<string, unknown>> = Array.from(this.bidsOffers.values())
        .filter((b) => b.artworkId === art.artworkId)
        .map((b) => this.hydrateBid(b));

      const bidWhere = (include?.bidsOffers as { where?: Record<string, unknown> } | undefined)
        ?.where;
      if (bidWhere?.type) {
        bids = bids.filter((b) => b.type === bidWhere.type);
      }
      if (bidWhere?.bidStatus) {
        bids = bids.filter((b) => b.bidStatus === bidWhere.bidStatus);
      }
      bids.sort((a, b) => Number(b.amount) - Number(a.amount));

      return {
        ...art,
        artist: { fullName: (artist?.fullName as string) ?? 'Artist' },
        primaryCategory: cat ?? null,
        artworkCategories: cat ? [{ category: cat }] : [],
        bidsOffers: bids,
      };
    },
  };

  bidOffer = {
    findUnique: async ({ where }: { where: { bidId: string } }) => {
      const row = this.bidsOffers.get(where.bidId);
      return row ? this.hydrateBid(row) : null;
    },
    findMany: async ({
      where,
    }: {
      where: { type?: PrismaBidOfferType; artwork?: { artistId: string } };
    }) => {
      return Array.from(this.bidsOffers.values())
        .filter((b) => !where.type || b.type === where.type)
        .filter((b) => {
          if (!where.artwork?.artistId) return true;
          const art = this.artworks.get(b.artworkId as string);
          return art?.artistId === where.artwork.artistId;
        })
        .map((b) => this.hydrateBid(b));
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const record = {
        bidId: randomUUID(),
        parentOfferId: null,
        message: null,
        expiresAt: null,
        createdAt: new Date(),
        ...data,
      };
      this.bidsOffers.set(record.bidId as string, record);
      return this.hydrateBid(record);
    },
    update: async ({
      where,
      data,
    }: {
      where: { bidId: string };
      data: Record<string, unknown>;
    }) => {
      const existing = this.bidsOffers.get(where.bidId);
      if (!existing) throw new Error('BidOffer not found');
      const updated = { ...existing, ...data };
      this.bidsOffers.set(where.bidId, updated);
      return this.hydrateBid(updated);
    },
  };

  $transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const tx = {
      artwork: {
        findUnique: this.artwork.findUnique,
        update: async ({
          where,
          data,
        }: {
          where: { artworkId: string };
          data: Record<string, unknown>;
        }) => {
          const art = this.artworks.get(where.artworkId)!;
          const updated = {
            ...art,
            ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
          };
          this.artworks.set(where.artworkId, updated);
          return updated;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { artworkId: string; status: { in: string[] } };
          data: { status: PrismaArtworkStatus };
        }) => {
          const art = this.artworks.get(where.artworkId);
          if (!art || !where.status.in.includes(art.status as string)) return { count: 0 };
          art.status = data.status;
          return { count: 1 };
        },
      },
      bidOffer: {
        create: this.bidOffer.create,
        update: this.bidOffer.update,
        updateMany: async ({
          where,
          data,
        }: {
          where: {
            artworkId: string;
            type?: PrismaBidOfferType;
            bidStatus?: PrismaBidOfferStatus;
            bidId?: { not: string };
          };
          data: { bidStatus: PrismaBidOfferStatus };
        }) => {
          let count = 0;
          for (const row of this.bidsOffers.values()) {
            if (row.artworkId !== where.artworkId) continue;
            if (where.type && row.type !== where.type) continue;
            if (where.bidStatus && row.bidStatus !== where.bidStatus) continue;
            if (where.bidId?.not && row.bidId === where.bidId.not) continue;
            row.bidStatus = data.bidStatus;
            count += 1;
          }
          return { count };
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
            orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
            createdAt: new Date(),
            items,
          };
          this.orders.set(orderId, record);
          return record;
        },
      },
    };
    return fn(tx);
  };
}

describe('Variable-Price Engine: Live WebSocket Auctions & Offers', () => {
  let app: INestApplication;
  let prismaMock: InMemoryBiddingPrismaService;
  let baseUrl = '';
  let artistToken = '';
  let buyerAToken = '';
  let buyerBToken = '';
  let buyerBId = '';
  let auctionArtworkId = '';
  let offerArtworkId = '';

  before(async () => {
    prismaMock = new InMemoryBiddingPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-bidding-ws',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-bidding-ws',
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
        BiddingModule,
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
    await app.listen(0);
    baseUrl = await app.getUrl();

    const artistRes = await request(baseUrl)
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Elena Vance',
        email: 'elena.auction@studio.art',
        password: 'ArtistPassword123!',
        artistBio: 'Contemporary painter hosting live auctions and studio offers.',
        portfolioUrls: ['https://elenavance.example.com'],
      })
      .expect(201);
    artistToken = artistRes.body.accessToken as string;

    const seeded = prismaMock.seedVariableArtworks(artistRes.body.user.userId as string);
    auctionArtworkId = seeded.auctionArtworkId;
    offerArtworkId = seeded.offerArtworkId;

    const buyerARes = await request(baseUrl)
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Collector Alpha',
        email: 'alpha@collector.art',
        password: 'CollectorPassword123!',
      })
      .expect(201);
    buyerAToken = buyerARes.body.accessToken as string;

    const buyerBRes = await request(baseUrl)
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Collector Beta',
        email: 'beta@collector.art',
        password: 'CollectorPassword123!',
      })
      .expect(201);
    buyerBToken = buyerBRes.body.accessToken as string;
    buyerBId = buyerBRes.body.user.userId as string;
  });

  after(async () => {
    await app.close();
  });

  it('broadcasts live bids across two Socket.IO sessions, enforces increments, extends anti-sniping, and creates winning order', async () => {
    const socketA: Socket = ioClient(`${baseUrl}/auctions`, {
      auth: { token: buyerAToken },
      transports: ['websocket'],
    });
    const socketB: Socket = ioClient(`${baseUrl}/auctions`, {
      auth: { token: buyerBToken },
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise<void>((resolve) => socketA.on('connect', () => resolve())),
        new Promise<void>((resolve) => socketB.on('connect', () => resolve())),
      ]);

      await new Promise<void>((resolve) =>
        socketA.emit('auction:join', { artworkId: auctionArtworkId }, () => resolve()),
      );
      await new Promise<void>((resolve) =>
        socketB.emit('auction:join', { artworkId: auctionArtworkId }, () => resolve()),
      );

      // 1. Buyer A places opening bid $1400 -> both sessions receive real-time broadcast
      const bid1ReceivedByB = new Promise<Record<string, unknown>>((resolve) => {
        socketB.once('auction:bid_placed', (payload: Record<string, unknown>) => resolve(payload));
      });

      const ack1 = await new Promise<{ ok: boolean; currentHighestBid?: number }>((resolve) => {
        socketA.emit(
          'auction:place_bid',
          { artworkId: auctionArtworkId, amount: 1400 },
          (ack: { ok: boolean; currentHighestBid?: number }) => resolve(ack),
        );
      });
      assert.equal(ack1.ok, true);
      assert.equal(ack1.currentHighestBid, 1400);

      const broadcast1 = await bid1ReceivedByB;
      assert.equal(broadcast1.currentHighestBid, 1400);
      assert.equal(broadcast1.minimumNextBid, 1500);
      assert.equal(broadcast1.reserveMet, false);

      // 2. Under-increment bid ($1450 < $1500) must be rejected
      await request(baseUrl)
        .post(`/api/bidding/${auctionArtworkId}/bids`)
        .set('Authorization', `Bearer ${buyerBToken}`)
        .send({ amount: 1450 })
        .expect(400);

      // 3. Buyer B bids $1650 within final 2 minutes -> meets reserve & triggers 2-min anti-sniping extension
      const prevEndTime = (
        prismaMock.artworks.get(auctionArtworkId)!.auctionEndAt as Date
      ).getTime();

      const bid2ReceivedByA = new Promise<Record<string, unknown>>((resolve) => {
        socketA.once('auction:bid_placed', (payload: Record<string, unknown>) => resolve(payload));
      });

      const ack2 = await new Promise<{ ok: boolean }>((resolve) => {
        socketB.emit(
          'auction:place_bid',
          { artworkId: auctionArtworkId, amount: 1650 },
          (ack: { ok: boolean }) => resolve(ack),
        );
      });
      assert.equal(ack2.ok, true);

      const broadcast2 = await bid2ReceivedByA;
      assert.equal(broadcast2.currentHighestBid, 1650);
      assert.equal(broadcast2.reserveMet, true);
      assert.equal(broadcast2.extendedByAntiSniping, true);
      assert.ok(new Date(broadcast2.auctionEndAt as string).getTime() > prevEndTime);

      // 4. Finalize auction -> creates payable checkout order for winning bidder (Buyer B)
      const closedPromise = new Promise<Record<string, unknown>>((resolve) => {
        socketB.once('auction:closed', (payload: Record<string, unknown>) => resolve(payload));
      });

      const finalizeRes = await request(baseUrl)
        .post(`/api/bidding/${auctionArtworkId}/finalize`)
        .set('Authorization', `Bearer ${artistToken}`)
        .expect(201);

      assert.equal(finalizeRes.body.won, true);
      assert.equal(finalizeRes.body.order.customerId, buyerBId);
      assert.equal(finalizeRes.body.order.subtotalAmount, 1650);
      assert.equal(finalizeRes.body.order.orderStatus, 'PENDING_PAYMENT');

      const closedEvent = await closedPromise;
      assert.equal(closedEvent.won, true);
      assert.equal(closedEvent.orderId, finalizeRes.body.order.orderId);
    } finally {
      socketA.disconnect();
      socketB.disconnect();
    }
  });

  it('supports Make an Offer negotiation (submit -> artist counter -> collector accept -> order)', async () => {
    const offerRes = await request(baseUrl)
      .post(`/api/bidding/${offerArtworkId}/offers`)
      .set('Authorization', `Bearer ${buyerAToken}`)
      .send({ amount: 1300, message: 'Would you consider $1,300?' })
      .expect(201);

    assert.equal(offerRes.body.bidStatus, 'ACTIVE');
    const offerId = offerRes.body.bidId as string;

    // Customer cannot accept/counter their own offer -> 403
    await request(baseUrl)
      .post(`/api/bidding/offers/${offerId}/respond`)
      .set('Authorization', `Bearer ${buyerAToken}`)
      .send({ action: 'ACCEPT' })
      .expect(403);

    // Artist counters at $1500
    const counterRes = await request(baseUrl)
      .post(`/api/bidding/offers/${offerId}/respond`)
      .set('Authorization', `Bearer ${artistToken}`)
      .send({ action: 'COUNTER', counterAmount: 1500, message: 'Can meet at $1,500.' })
      .expect(201);

    assert.equal(counterRes.body.offer.bidStatus, 'COUNTERED');
    assert.equal(counterRes.body.offer.amount, 1500);
    const counterOfferId = counterRes.body.offer.bidId as string;

    // Collector accepts counter-offer -> creates payable order & reserves artwork
    const acceptRes = await request(baseUrl)
      .post(`/api/bidding/offers/${counterOfferId}/accept-counter`)
      .set('Authorization', `Bearer ${buyerAToken}`)
      .expect(201);

    assert.equal(acceptRes.body.offer.bidStatus, 'ACCEPTED');
    assert.equal(acceptRes.body.order.subtotalAmount, 1500);
    assert.equal(acceptRes.body.order.orderStatus, 'PENDING_PAYMENT');
    assert.equal(prismaMock.artworks.get(offerArtworkId)!.status, PrismaArtworkStatus.RESERVED);
  });
});
