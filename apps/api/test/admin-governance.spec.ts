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
  PaymentStatus as PrismaPaymentStatus,
  PricingMode as PrismaPricingMode,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AdminModule } from '../src/admin/admin.module';
import { AuthModule } from '../src/auth/auth.module';
import { CommerceModule } from '../src/commerce/commerce.module';
import { MediaModule } from '../src/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisModule } from '../src/redis/redis.module';
import { SearchModule } from '../src/search/search.module';

class InMemoryAdminPrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly addresses = new Map<string, Record<string, unknown>>();
  readonly cartItems = new Map<string, Record<string, unknown>>();
  readonly orders = new Map<string, Record<string, unknown>>();
  readonly orderItems = new Map<string, Record<string, unknown>>();
  readonly payments = new Map<string, Record<string, unknown>>();
  readonly shipments = new Map<string, Record<string, unknown>>();
  readonly disputes = new Map<string, Record<string, unknown>>();
  readonly platformSettings = new Map<
    string,
    { key: string; value: string; description?: string; updatedBy?: string; updatedAt: Date }
  >([
    [
      'default_platform_commission_percent',
      {
        key: 'default_platform_commission_percent',
        value: '15.00',
        updatedAt: new Date(),
      },
    ],
    [
      'estimated_gateway_fee_percent',
      {
        key: 'estimated_gateway_fee_percent',
        value: '3.00',
        updatedAt: new Date(),
      },
    ],
  ]);

  readonly user = {
    findUnique: ({ where }: { where: { userId?: string; email?: string } }) => {
      if (where.userId) return Promise.resolve(this.users.get(where.userId) ?? null);
      if (where.email) {
        const found = Array.from(this.users.values()).find((u) => u['email'] === where.email);
        return Promise.resolve(found ?? null);
      }
      return Promise.resolve(null);
    },
    findMany: ({ where }: { where?: { role?: string; kycStatus?: string } }) => {
      let rows = Array.from(this.users.values());
      if (where?.role) rows = rows.filter((u) => u['role'] === where.role);
      if (where?.kycStatus) rows = rows.filter((u) => u['kycStatus'] === where.kycStatus);
      return Promise.resolve(
        rows.map((u) => ({
          ...u,
          _count: {
            artworks: Array.from(this.artworks.values()).filter(
              (a) => a['artistId'] === u['userId'],
            ).length,
          },
        })),
      );
    },
    create: ({ data }: { data: Record<string, unknown> }) => {
      const userId = randomUUID();
      const now = new Date();
      const record = {
        userId,
        kycStatus: PrismaKycStatus.PENDING,
        payoutAccountId: null,
        artistBio: null,
        portfolioUrls: [],
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      this.users.set(userId, record);
      return Promise.resolve({ ...record });
    },
    update: ({ where, data }: { where: { userId: string }; data: Record<string, unknown> }) => {
      const u = this.users.get(where.userId);
      if (!u) return Promise.resolve(null);
      Object.assign(u, data, { updatedAt: new Date() });
      return Promise.resolve({
        ...u,
        _count: {
          artworks: Array.from(this.artworks.values()).filter((a) => a['artistId'] === u['userId'])
            .length,
        },
      });
    },
  };

  readonly category = {
    findMany: () => Promise.resolve(Array.from(this.categories.values())),
    findUnique: ({ where }: { where: { categoryId?: string; slug?: string } }) => {
      if (where.categoryId) return Promise.resolve(this.categories.get(where.categoryId) ?? null);
      if (where.slug) {
        const found = Array.from(this.categories.values()).find((c) => c['slug'] === where.slug);
        return Promise.resolve(found ?? null);
      }
      return Promise.resolve(null);
    },
    create: ({ data }: { data: Record<string, unknown> }) => {
      const categoryId = randomUUID();
      const row = {
        categoryId,
        parentId: null,
        description: null,
        sortOrder: 0,
        commissionRatePercent: null,
        ...data,
      };
      this.categories.set(categoryId, row);
      return Promise.resolve({ ...row });
    },
    update: ({ where, data }: { where: { categoryId: string }; data: Record<string, unknown> }) => {
      const row = this.categories.get(where.categoryId);
      if (!row) return Promise.resolve(null);
      Object.assign(row, data);
      return Promise.resolve({ ...row });
    },
    count: ({ where }: { where: { parentId?: string } }) => {
      const count = Array.from(this.categories.values()).filter(
        (c) => c['parentId'] === where.parentId,
      ).length;
      return Promise.resolve(count);
    },
    delete: ({ where }: { where: { categoryId: string } }) => {
      const row = this.categories.get(where.categoryId);
      this.categories.delete(where.categoryId);
      return Promise.resolve(row ?? null);
    },
  };

  readonly artwork = {
    findMany: ({ where }: { where?: { status?: string } }) => {
      let rows = Array.from(this.artworks.values());
      if (where?.status) rows = rows.filter((a) => a['status'] === where.status);
      return Promise.resolve(rows.map((a) => this.hydrateArtwork(a)));
    },
    findUnique: ({ where }: { where: { artworkId: string } }) => {
      const a = this.artworks.get(where.artworkId);
      return Promise.resolve(a ? this.hydrateArtwork(a) : null);
    },
    count: ({ where }: { where: { categoryId?: string } }) => {
      const count = Array.from(this.artworks.values()).filter(
        (a) => a['categoryId'] === where.categoryId,
      ).length;
      return Promise.resolve(count);
    },
    update: ({ where, data }: { where: { artworkId: string }; data: Record<string, unknown> }) => {
      const a = this.artworks.get(where.artworkId);
      if (!a) return Promise.resolve(null);
      Object.assign(a, data, { updatedAt: new Date() });
      return Promise.resolve(this.hydrateArtwork(a));
    },
    updateMany: ({
      where,
      data,
    }: {
      where: { artworkId: string; status?: string };
      data: { status: string };
    }) => {
      const a = this.artworks.get(where.artworkId);
      if (!a || (where.status && a['status'] !== where.status)) {
        return Promise.resolve({ count: 0 });
      }
      a['status'] = data.status;
      return Promise.resolve({ count: 1 });
    },
  };

  readonly address = {
    findUnique: ({ where }: { where: { addressId: string } }) =>
      Promise.resolve(this.addresses.get(where.addressId) ?? null),
    findFirst: ({ where }: { where: { userId: string } }) => {
      const found = Array.from(this.addresses.values()).find((a) => a['userId'] === where.userId);
      return Promise.resolve(found ?? null);
    },
    findMany: ({ where }: { where?: { userId?: string } }) => {
      const rows = Array.from(this.addresses.values()).filter(
        (a) => !where?.userId || a['userId'] === where.userId,
      );
      return Promise.resolve(rows);
    },
    create: ({ data }: { data: Record<string, unknown> }) => {
      const addressId = randomUUID();
      const row = { addressId, createdAt: new Date(), ...data };
      this.addresses.set(addressId, row);
      return Promise.resolve({ ...row });
    },
  };

  readonly cartItem = {
    findMany: ({ where }: { where: { customerId: string } }) => {
      const rows = Array.from(this.cartItems.values())
        .filter((c) => c['customerId'] === where.customerId)
        .map((c) => ({
          ...c,
          artwork: this.hydrateArtwork(this.artworks.get(c['artworkId'] as string)!),
        }));
      return Promise.resolve(rows);
    },
    upsert: ({
      where,
      create,
      update,
    }: {
      where: { customerId_artworkId: { customerId: string; artworkId: string } };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }) => {
      const existing = Array.from(this.cartItems.values()).find(
        (c) =>
          c['customerId'] === where.customerId_artworkId.customerId &&
          c['artworkId'] === where.customerId_artworkId.artworkId,
      );
      if (existing) {
        Object.assign(existing, update);
        return Promise.resolve({ ...existing });
      }
      const cartItemId = randomUUID();
      const row = { cartItemId, addedAt: new Date(), ...create };
      this.cartItems.set(cartItemId, row);
      return Promise.resolve({ ...row });
    },
    deleteMany: ({ where }: { where: { customerId?: string } }) => {
      let count = 0;
      for (const [id, c] of this.cartItems.entries()) {
        if (!where.customerId || c['customerId'] === where.customerId) {
          this.cartItems.delete(id);
          count += 1;
        }
      }
      return Promise.resolve({ count });
    },
  };

  readonly order = {
    findUnique: ({
      where,
      include,
    }: {
      where: { orderId: string };
      include?: Record<string, unknown>;
    }) => {
      const o = this.orders.get(where.orderId);
      if (!o) return Promise.resolve(null);
      return Promise.resolve(this.hydrateOrder(o, include));
    },
    findMany: ({
      where,
      include,
    }: {
      where?: {
        customerId?: string;
        orderStatus?: string;
        reservationExpiresAt?: { lt?: Date };
      };
      include?: Record<string, unknown>;
    }) => {
      let rows = Array.from(this.orders.values());
      if (where?.customerId) rows = rows.filter((o) => o['customerId'] === where.customerId);
      if (where?.orderStatus) rows = rows.filter((o) => o['orderStatus'] === where.orderStatus);
      if (where?.reservationExpiresAt?.lt) {
        const cutoff = where.reservationExpiresAt.lt.getTime();
        rows = rows.filter((o) => {
          const exp = o['reservationExpiresAt'] as Date | null | undefined;
          return exp instanceof Date && exp.getTime() < cutoff;
        });
      }
      return Promise.resolve(rows.map((o) => this.hydrateOrder(o, include)));
    },
    create: ({ data }: { data: Record<string, unknown> }) => {
      const orderId = randomUUID();
      const now = new Date();
      const itemsInput =
        (data['items'] as { create?: Array<Record<string, unknown>> })?.create ?? [];
      const orderRecord: Record<string, unknown> = {
        ...data,
        orderId,
        createdAt: now,
        updatedAt: now,
      };
      delete orderRecord['items'];
      this.orders.set(orderId, orderRecord);

      for (const item of itemsInput) {
        const orderItemId = randomUUID();
        this.orderItems.set(orderItemId, { orderItemId, orderId, ...item });
      }
      return Promise.resolve(
        this.hydrateOrder(orderRecord, { items: true, shippingAddress: true }),
      );
    },
    update: ({ where, data }: { where: { orderId: string }; data: Record<string, unknown> }) => {
      const o = this.orders.get(where.orderId);
      if (!o) return Promise.resolve(null);
      Object.assign(o, data, { updatedAt: new Date() });
      return Promise.resolve({ ...o });
    },
  };

  readonly payment = {
    findUnique: ({ where }: { where: { paymentId: string } }) =>
      Promise.resolve(this.payments.get(where.paymentId) ?? null),
    findMany: () => {
      const rows = Array.from(this.payments.values()).map((p) => {
        const order = this.orders.get(p['orderId'] as string);
        const items = Array.from(this.orderItems.values())
          .filter((i) => i['orderId'] === p['orderId'])
          .map((i) => ({
            artwork: {
              title: this.artworks.get(i['artworkId'] as string)?.['title'] ?? 'Artwork',
            },
          }));
        const aw = p['artworkId'] ? this.artworks.get(p['artworkId'] as string) : null;
        return {
          ...p,
          order: order
            ? { orderNumber: order['orderNumber'], orderStatus: order['orderStatus'], items }
            : null,
          artwork: aw ? { title: aw['title'] } : null,
        };
      });
      return Promise.resolve(rows);
    },
    update: ({ where, data }: { where: { paymentId: string }; data: Record<string, unknown> }) => {
      const p = this.payments.get(where.paymentId);
      if (!p) return Promise.resolve(null);
      Object.assign(p, data);
      return Promise.resolve({ ...p });
    },
    updateMany: ({
      where,
      data,
    }: {
      where: { orderId: string };
      data: Record<string, unknown>;
    }) => {
      let count = 0;
      for (const p of this.payments.values()) {
        if (p['orderId'] === where.orderId) {
          Object.assign(p, data);
          count += 1;
        }
      }
      return Promise.resolve({ count });
    },
  };

  readonly shipment = {
    update: ({ where, data }: { where: { shipmentId: string }; data: Record<string, unknown> }) => {
      const s = this.shipments.get(where.shipmentId);
      if (!s) return Promise.resolve(null);
      Object.assign(s, data);
      return Promise.resolve({ ...s });
    },
  };

  readonly dispute = {
    create: ({ data }: { data: Record<string, unknown> }) => {
      const disputeId = randomUUID();
      const now = new Date();
      const row = {
        disputeId,
        resolutionNotes: null,
        resolvedByUserId: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      this.disputes.set(disputeId, row);
      return Promise.resolve(this.hydrateDispute(row));
    },
    findMany: () =>
      Promise.resolve(Array.from(this.disputes.values()).map((d) => this.hydrateDispute(d))),
    findUnique: ({ where }: { where: { disputeId: string } }) => {
      const d = this.disputes.get(where.disputeId);
      return Promise.resolve(d ? this.hydrateDispute(d) : null);
    },
    update: ({ where, data }: { where: { disputeId: string }; data: Record<string, unknown> }) => {
      const d = this.disputes.get(where.disputeId);
      if (!d) return Promise.resolve(null);
      Object.assign(d, data, { updatedAt: new Date() });
      return Promise.resolve(this.hydrateDispute(d));
    },
  };

  readonly platformSetting = {
    findUnique: ({ where }: { where: { key: string } }) =>
      Promise.resolve(this.platformSettings.get(where.key) ?? null),
    upsert: ({
      where,
      update,
      create,
    }: {
      where: { key: string };
      update: { value: string; updatedBy?: string };
      create: { key: string; value: string; description?: string; updatedBy?: string };
    }) => {
      const existing = this.platformSettings.get(where.key);
      if (existing) {
        existing.value = update.value;
        existing.updatedBy = update.updatedBy;
        existing.updatedAt = new Date();
        return Promise.resolve({ ...existing });
      }
      const row = { ...create, updatedAt: new Date() };
      this.platformSettings.set(where.key, row);
      return Promise.resolve({ ...row });
    },
  };

  async $transaction<T>(fn: (tx: this) => Promise<T>): Promise<T> {
    return fn(this);
  }
  async $connect() {
    return;
  }
  async $disconnect() {
    return;
  }

  private hydrateArtwork(a: Record<string, unknown>) {
    const artist = this.users.get(a['artistId'] as string);
    const cat = this.categories.get(a['categoryId'] as string);
    return {
      ...a,
      artworkCategories: [],
      artist: artist ? { fullName: artist['fullName'], userId: artist['userId'] } : null,
      primaryCategory: cat
        ? {
            name: cat['name'],
            commissionRatePercent: cat['commissionRatePercent'] ?? null,
          }
        : null,
    };
  }

  private hydrateOrder(o: Record<string, unknown>, include?: Record<string, unknown>) {
    const out: Record<string, unknown> = { ...o };
    if (include?.shippingAddress) {
      out['shippingAddress'] = this.addresses.get(o['shippingAddressId'] as string) ?? null;
    }
    if (include?.items) {
      out['items'] = Array.from(this.orderItems.values())
        .filter((i) => i['orderId'] === o['orderId'])
        .map((item) => {
          const aw = this.artworks.get(item['artworkId'] as string);
          const artist = this.users.get(item['artistId'] as string);
          return {
            ...item,
            artwork: aw ?? null,
            artist: artist ? { fullName: artist['fullName'] } : null,
          };
        });
    }
    return out;
  }

  private hydrateDispute(d: Record<string, unknown>) {
    const order = this.orders.get(d['orderId'] as string);
    const opener = this.users.get(d['openedByUserId'] as string);
    return {
      ...d,
      order: order ? { orderNumber: order['orderNumber'] } : null,
      openedBy: opener ? { fullName: opener['fullName'] } : null,
    };
  }
}

function makeDecimal(val: number) {
  return { toString: () => val.toFixed(2) };
}

describe('Prompt 11 — Admin Governance, KYC, Dynamic Commission, CSV & Disputes', () => {
  let app: INestApplication;
  let prismaMock: InMemoryAdminPrismaService;

  let adminToken: string;
  let customerToken: string;
  let artistId: string;
  let artworkId: string;
  let categoryId: string;
  let addressId: string;
  let paymentId: string;
  let existingOrderId: string;

  before(async () => {
    prismaMock = new InMemoryAdminPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        RedisModule,
        MediaModule,
        SearchModule,
        AuthModule,
        CommerceModule,
        AdminModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    // Seed ADMIN user directly with argon2 hash
    const adminId = randomUUID();
    const adminEmail = `admin-${adminId.slice(0, 8)}@atelier.test`;
    prismaMock.users.set(adminId, {
      userId: adminId,
      email: adminEmail,
      passwordHash: await argon2.hash('AdminPass@123'),
      fullName: 'Chief Curator Admin',
      role: PrismaUserRole.ADMIN,
      kycStatus: PrismaKycStatus.APPROVED,
      payoutAccountId: null,
      artistBio: null,
      portfolioUrls: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: adminEmail, password: 'AdminPass@123' });
    assert.equal(adminLogin.status, 200);
    adminToken = (adminLogin.body as { accessToken: string }).accessToken;

    // Register pending Artist
    const artReg = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Pending Artist',
        email: `art-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
        artistBio: 'Abstract oil painter',
        portfolioUrls: ['https://example.com/art'],
      });
    assert.equal(artReg.status, 201);
    artistId = (artReg.body as { user: { userId: string } }).user.userId;

    // Register Customer + address
    const custReg = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Buyer Collector',
        email: `cust-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
      });
    assert.equal(custReg.status, 201);
    const custBody = custReg.body as { accessToken: string; user: { userId: string } };
    customerToken = custBody.accessToken;

    addressId = randomUUID();
    prismaMock.addresses.set(addressId, {
      addressId,
      userId: custBody.user.userId,
      label: 'Primary',
      recipientName: 'Buyer Collector',
      line1: '100 Museum Mile',
      line2: null,
      city: 'New York',
      state: 'NY',
      postalCode: '10028',
      countryCode: 'US',
      phone: null,
      isDefault: true,
    });

    // Seed category & pending artwork
    categoryId = randomUUID();
    prismaMock.categories.set(categoryId, {
      categoryId,
      parentId: null,
      name: 'Abstract Expressionism',
      slug: 'abstract-expressionism',
      taxonomyAxis: PrismaTaxonomyAxis.MOVEMENT,
      description: 'Post-WWII abstract movement',
      sortOrder: 1,
      commissionRatePercent: null,
    });

    artworkId = randomUUID();
    prismaMock.artworks.set(artworkId, {
      artworkId,
      artistId,
      categoryId,
      title: 'Solaris Study',
      slug: 'solaris-study',
      medium: 'Acrylic on Canvas',
      status: PrismaArtworkStatus.PENDING_REVIEW,
      pricingMode: PrismaPricingMode.FIXED,
      basePrice: makeDecimal(1000),
      widthCm: makeDecimal(80),
      heightCm: makeDecimal(60),
      depthCm: null,
      substrate: 'Canvas',
      editionInfo: '1 of 1',
      yearCreated: 2025,
      provenance: 'Artist Studio',
      description: 'Abstract study.',
      dominantColorHex: '#D97706',
      colorFamily: 'Warm',
      tags: ['abstract'],
      thumbnailUrl: null,
      previewUrl: null,
      isFeatured: false,
      viewCount: 0,
      favoriteCount: 0,
      reservePrice: null,
      minBidIncrement: null,
      auctionStartsAt: null,
      auctionEndsAt: null,
      currentHighestBid: null,
      orientation: PrismaOrientation.LANDSCAPE,
      currency: 'USD',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed one settled order + payment for ledger CSV & dispute tests
    existingOrderId = randomUUID();
    const existingItemId = randomUUID();
    prismaMock.orderItems.set(existingItemId, {
      orderItemId: existingItemId,
      orderId: existingOrderId,
      artworkId,
      artistId,
      unitPrice: makeDecimal(1000),
      commissionRatePercent: makeDecimal(15),
      platformFee: makeDecimal(150),
      artistNet: makeDecimal(820),
    });
    prismaMock.orders.set(existingOrderId, {
      orderId: existingOrderId,
      orderNumber: 'ORD-LEDGER-001',
      customerId: custBody.user.userId,
      shippingAddressId: addressId,
      orderStatus: PrismaOrderStatus.SHIPPED,
      subtotalAmount: makeDecimal(1000),
      shippingAmount: makeDecimal(40),
      totalAmount: makeDecimal(1040),
      currency: 'USD',
      createdAt: new Date(),
    });
    paymentId = randomUUID();
    prismaMock.payments.set(paymentId, {
      paymentId,
      orderId: existingOrderId,
      customerId: custBody.user.userId,
      artworkId,
      provider: 'STRIPE',
      providerPaymentIntentId: 'pi_ledger_test',
      providerWebhookEventId: 'evt_ledger_test',
      grossAmount: makeDecimal(1000),
      platformFee: makeDecimal(150),
      gatewayFee: makeDecimal(30),
      artistNet: makeDecimal(820),
      commissionRatePercent: makeDecimal(15),
      currency: 'USD',
      paymentStatus: PrismaPaymentStatus.ESCROW_HELD,
      paidAt: new Date(),
      escrowReleasedAt: null,
      createdAt: new Date(),
    });
  });

  after(async () => {
    await app.close();
  });

  it('blocks non-admin access with 403 and approves pending artist KYC + artwork originality', async () => {
    const forbidden = await request(app.getHttpServer())
      .get('/api/admin/artists/queue')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);

    const kycRes = await request(app.getHttpServer())
      .patch(`/api/admin/artists/${artistId}/kyc`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kycStatus: 'APPROVED' });
    assert.equal(kycRes.status, 200);
    assert.equal((kycRes.body as { kycStatus: string }).kycStatus, 'APPROVED');

    const modRes = await request(app.getHttpServer())
      .patch(`/api/admin/artworks/${artworkId}/moderation`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'AVAILABLE' });
    assert.equal(modRes.status, 200);
    assert.equal((modRes.body as { status: string }).status, 'AVAILABLE');
  });

  it('updates global commission rate and reflects the new rate in subsequent checkout orders', async () => {
    const cfgRes = await request(app.getHttpServer())
      .patch('/api/admin/commission-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ defaultCommissionPercent: 12, estimatedGatewayFeePercent: 3 });

    assert.equal(cfgRes.status, 200);
    assert.equal(
      (cfgRes.body as { defaultCommissionPercent: number }).defaultCommissionPercent,
      12,
    );

    const addCartRes = await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ artworkId, includeFraming: false, includeCrating: false });
    assert.equal(addCartRes.status, 201);

    const checkoutRes = await request(app.getHttpServer())
      .post('/api/orders/checkout')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ shippingAddressId: addressId });
    assert.equal(checkoutRes.status, 201);

    const order = checkoutRes.body as {
      items: Array<{ commissionRatePercent: number; platformFee: number }>;
    };
    assert.equal(order.items[0]?.commissionRatePercent, 12);
    assert.equal(order.items[0]?.platformFee, 120);
  });

  it('exports platform financial ledger CSV and resolves disputes with escrow refund', async () => {
    const csvRes = await request(app.getHttpServer())
      .get('/api/admin/ledger/export.csv')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['content-type'] ?? '', /text\/csv/);
    assert.ok(csvRes.text.includes('paymentId,orderNumber,artworkTitle'));
    assert.ok(csvRes.text.includes('ORD-LEDGER-001'));

    const openRes = await request(app.getHttpServer())
      .post('/api/disputes')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId: existingOrderId,
        reason: 'Transit Frame Damage',
        description: 'Corner of wooden frame cracked in transit.',
      });
    assert.equal(openRes.status, 201);
    const disputeId = (openRes.body as { disputeId: string }).disputeId;

    const resolveRes = await request(app.getHttpServer())
      .post(`/api/admin/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'RESOLVED_REFUND',
        resolutionNotes: 'Insurance claim approved; full refund issued.',
        escrowAction: 'REFUND_BUYER',
      });
    assert.equal(resolveRes.status, 200);
    assert.equal((resolveRes.body as { status: string }).status, 'RESOLVED_REFUND');
    assert.equal(
      prismaMock.payments.get(paymentId)?.['paymentStatus'],
      PrismaPaymentStatus.REFUNDED,
    );
    assert.equal(
      prismaMock.orders.get(existingOrderId)?.['orderStatus'],
      PrismaOrderStatus.CANCELLED,
    );
  });
});
