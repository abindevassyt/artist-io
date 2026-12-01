/**
 * payment-webhook.spec.ts
 *
 * Integration tests for Prompt 09:
 *   - POST /api/payments/checkout-session  → commission split, clientSecret
 *   - POST /api/payments/sandbox/settle    → idempotent settlement, artwork SOLD, order PAID
 *   - GET  /api/payments/artist/ledger     → escrow ledger entries
 *   - RBAC guard: CUSTOMER cannot access artist ledger
 */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ArtworkStatus as PrismaArtworkStatus,
  KycStatus as PrismaKycStatus,
  OrderStatus as PrismaOrderStatus,
  PricingMode as PrismaPricingMode,
  ArtworkOrientation as PrismaOrientation,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthModule } from '../src/auth/auth.module';
import { MediaModule } from '../src/media/media.module';
import { PaymentsModule } from '../src/payments/payments.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisModule } from '../src/redis/redis.module';
import { SearchModule } from '../src/search/search.module';

// ---------------------------------------------------------------------------
// In-memory Prisma mock
// ---------------------------------------------------------------------------

class InMemoryPaymentPrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly orders = new Map<string, Record<string, unknown>>();
  readonly orderItems = new Map<string, Record<string, unknown>>();
  readonly payments = new Map<string, Record<string, unknown>>();
  readonly platformSettings = new Map<string, { key: string; value: string }>([
    [
      'default_platform_commission_percent',
      { key: 'default_platform_commission_percent', value: '15.00' },
    ],
    ['estimated_gateway_fee_percent', { key: 'estimated_gateway_fee_percent', value: '3.00' }],
  ]);

  // ---- user ----
  readonly user = {
    findUnique: ({ where }: { where: { userId?: string; email?: string } }) => {
      if (where.userId) return Promise.resolve(this.users.get(where.userId) ?? null);
      if (where.email) {
        const found = Array.from(this.users.values()).find((u) => u['email'] === where.email);
        return Promise.resolve(found ?? null);
      }
      return Promise.resolve(null);
    },
    create: ({ data }: { data: Record<string, unknown> }) => {
      const userId = randomUUID();
      const record = {
        userId,
        kycStatus: PrismaKycStatus.PENDING,
        payoutAccountId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      this.users.set(userId, record);
      return Promise.resolve({ ...record });
    },
    update: ({ where, data }: { where: { userId: string }; data: Record<string, unknown> }) => {
      const user = this.users.get(where.userId);
      if (!user) return Promise.resolve(null);
      Object.assign(user, data, { updatedAt: new Date() });
      return Promise.resolve({ ...user });
    },
  };

  // ---- artwork ----
  readonly artwork = {
    findUnique: ({ where }: { where: { artworkId: string } }) =>
      Promise.resolve(this.artworks.get(where.artworkId) ?? null),
    updateMany: ({
      where,
      data,
    }: {
      where: { artworkId: string; status?: { in: string[] } };
      data: { status: string };
    }) => {
      const aw = this.artworks.get(where.artworkId);
      if (!aw) return Promise.resolve({ count: 0 });
      if (where.status?.in && !where.status.in.includes(aw['status'] as string)) {
        return Promise.resolve({ count: 0 });
      }
      aw['status'] = data.status;
      return Promise.resolve({ count: 1 });
    },
  };

  // ---- order ----
  readonly order = {
    findUnique: ({
      where,
      include,
      select,
    }: {
      where: { orderId: string };
      include?: Record<string, unknown>;
      select?: Record<string, unknown>;
    }) => {
      const order = this.orders.get(where.orderId);
      if (!order) return Promise.resolve(null);
      if (select) {
        const result: Record<string, unknown> = {};
        for (const key of Object.keys(select)) result[key] = order[key];
        return Promise.resolve(result);
      }
      if (include?.items) {
        // Attach order items with artwork/artist relations
        const items = Array.from(this.orderItems.values())
          .filter((i) => i['orderId'] === order['orderId'])
          .map((item) => {
            const artwork = this.artworks.get(item['artworkId'] as string);
            const artist = this.users.get(item['artistId'] as string);
            return {
              ...item,
              artwork: artwork ? { title: artwork['title'] } : null,
              artist: artist
                ? { payoutAccountId: artist['payoutAccountId'], kycStatus: artist['kycStatus'] }
                : null,
            };
          });
        return Promise.resolve({ ...order, items });
      }
      return Promise.resolve({ ...order, items: [] });
    },
    update: ({ where, data }: { where: { orderId: string }; data: Record<string, unknown> }) => {
      const order = this.orders.get(where.orderId);
      if (!order) return Promise.resolve(null);
      Object.assign(order, data);
      return Promise.resolve({ ...order });
    },
  };

  // ---- payment ----
  readonly payment = {
    create: ({ data }: { data: Record<string, unknown> }) => {
      const paymentId = randomUUID();
      const payment = {
        paymentId,
        providerWebhookEventId: null,
        createdAt: new Date(),
        ...data,
      };
      this.payments.set(paymentId, payment);
      return Promise.resolve({ ...payment });
    },
    update: ({
      where,
      data,
    }: {
      where: { paymentId?: string; providerWebhookEventId?: string };
      data: Record<string, unknown>;
    }) => {
      let payment: Record<string, unknown> | undefined;
      if (where.paymentId) {
        payment = this.payments.get(where.paymentId);
      } else if (where.providerWebhookEventId) {
        payment = Array.from(this.payments.values()).find(
          (p) => p['providerWebhookEventId'] === where.providerWebhookEventId,
        );
      }
      if (!payment) return Promise.resolve(null);
      Object.assign(payment, data);
      return Promise.resolve({ ...payment });
    },
    findUnique: ({
      where,
      include,
    }: {
      where: {
        paymentId?: string;
        providerPaymentIntentId?: string;
        providerWebhookEventId?: string;
      };
      include?: Record<string, unknown>;
    }) => {
      let payment: Record<string, unknown> | undefined;
      if (where.paymentId) {
        payment = this.payments.get(where.paymentId);
      } else if (where.providerPaymentIntentId) {
        payment = Array.from(this.payments.values()).find(
          (p) => p['providerPaymentIntentId'] === where.providerPaymentIntentId,
        );
      } else if (where.providerWebhookEventId) {
        payment = Array.from(this.payments.values()).find(
          (p) => p['providerWebhookEventId'] === where.providerWebhookEventId,
        );
      }
      if (!payment) return Promise.resolve(null);
      if (include?.order) {
        const order = this.orders.get(payment['orderId'] as string);
        return Promise.resolve({ ...payment, order: order ?? null });
      }
      return Promise.resolve({ ...payment });
    },
    findFirst: ({ where }: { where: { orderId?: string }; orderBy?: { createdAt?: string } }) => {
      const matches = Array.from(this.payments.values()).filter((p) => {
        if (where.orderId && p['orderId'] !== where.orderId) return false;
        return true;
      });
      if (matches.length === 0) return Promise.resolve(null);
      // Sort descending by createdAt
      matches.sort(
        (a, b) =>
          new Date(b['createdAt'] as string).getTime() -
          new Date(a['createdAt'] as string).getTime(),
      );
      return Promise.resolve({ ...matches[0] });
    },
    findMany: ({
      where,
      include,
    }: {
      where: { orderId?: string; order?: { items?: { some: { artistId: string } } } };
      include?: Record<string, unknown>;
      orderBy?: Record<string, unknown>;
    }) => {
      let matches = Array.from(this.payments.values());
      if (where.orderId) {
        matches = matches.filter((p) => p['orderId'] === where.orderId);
      }
      if (where.order?.items?.some?.artistId) {
        const artistId = where.order.items.some.artistId;
        const artistOrderIds = Array.from(this.orderItems.values())
          .filter((i) => i['artistId'] === artistId)
          .map((i) => i['orderId']);
        matches = matches.filter((p) => artistOrderIds.includes(p['orderId'] as string));
      }
      if (include?.order || include?.artwork) {
        matches = matches.map((p) => {
          const result: Record<string, unknown> = { ...p };
          if (include?.order) {
            const order = this.orders.get(p['orderId'] as string);
            const items = Array.from(this.orderItems.values())
              .filter((i) => i['orderId'] === p['orderId'])
              .map((i) => {
                const aw = this.artworks.get(i['artworkId'] as string);
                return { artwork: { title: aw?.['title'] ?? 'Unknown' } };
              });
            result['order'] = order ? { ...order, items } : null;
          }
          if (include?.artwork) {
            const aw = this.artworks.get(p['artworkId'] as string);
            result['artwork'] = aw ? { title: aw['title'] } : null;
          }
          return result;
        });
      }
      return Promise.resolve(matches);
    },
  };

  // ---- platformSetting ----
  readonly platformSetting = {
    findUnique: ({ where }: { where: { key: string } }) =>
      Promise.resolve(this.platformSettings.get(where.key) ?? null),
  };

  // ---- $transaction ----
  async $transaction<T>(fn: (tx: this) => Promise<T>): Promise<T> {
    return fn(this);
  }

  // ---- $connect / $disconnect (required by PrismaService) ----
  async $connect() {
    return;
  }
  async $disconnect() {
    return;
  }

  onModuleInit() {
    return;
  }
  onModuleDestroy() {
    return;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDecimal(val: number) {
  return { toString: () => val.toFixed(2) };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Prompt 09 — Payment Webhook & Commission Ledger', () => {
  let app: INestApplication;
  let prismaMock: InMemoryPaymentPrismaService;

  // IDs
  let customerId: string;
  let artistId: string;
  let artworkId: string;
  let orderId: string;
  let customerToken: string;
  let artistToken: string;

  before(async () => {
    prismaMock = new InMemoryPaymentPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        RedisModule,
        MediaModule,
        SearchModule,
        AuthModule,
        PaymentsModule,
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

    // ---- Register customer & artist ----
    const custReg = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Pay Customer',
        email: `customer-pay-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
      });
    assert.equal(custReg.status, 201, `Customer register failed: ${JSON.stringify(custReg.body)}`);
    const custBody = custReg.body as { accessToken: string; user: { userId: string } };
    customerToken = custBody.accessToken;
    customerId = custBody.user.userId;

    const artReg = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Pay Artist',
        email: `artist-pay-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
        artistBio: 'Contemporary painter',
        portfolioUrls: ['https://example.com/portfolio'],
      });
    assert.equal(artReg.status, 201, `Artist register failed: ${JSON.stringify(artReg.body)}`);
    const artBody = artReg.body as { accessToken: string; user: { userId: string } };
    artistToken = artBody.accessToken;
    artistId = artBody.user.userId;

    const artistRecord = prismaMock.users.get(artistId);
    if (artistRecord) {
      artistRecord['kycStatus'] = PrismaKycStatus.APPROVED;
      artistRecord['payoutAccountId'] = 'acct_test_artist';
    }

    // ---- Seed artwork ----
    artworkId = randomUUID();
    prismaMock.artworks.set(artworkId, {
      artworkId,
      artistId,
      title: 'Crimson Dusk',
      slug: 'crimson-dusk',
      description: 'A sunset piece.',
      status: PrismaArtworkStatus.RESERVED,
      pricingMode: PrismaPricingMode.FIXED,
      listPrice: makeDecimal(500),
      commissionRatePercent: makeDecimal(15),
      widthCm: 60,
      heightCm: 80,
      orientation: PrismaOrientation.PORTRAIT,
      currency: 'USD',
      thumbnailUrl: null,
      previewUrl: null,
      s3OriginalKey: 'originals/crimson-dusk.jpg',
    });

    // ---- Seed order ----
    orderId = randomUUID();
    const orderItemId = randomUUID();

    prismaMock.orderItems.set(orderItemId, {
      orderItemId,
      orderId,
      artworkId,
      artistId,
      unitPrice: makeDecimal(500),
      commissionRatePercent: makeDecimal(15),
      platformFee: makeDecimal(75),
      artistNet: makeDecimal(410),
      artwork: { title: 'Crimson Dusk' },
      artist: { payoutAccountId: 'acct_test_artist', kycStatus: 'APPROVED' },
    });

    prismaMock.orders.set(orderId, {
      orderId,
      orderNumber: 'ORD-TEST-001',
      customerId,
      artworkId,
      currency: 'USD',
      subtotalAmount: makeDecimal(500),
      totalAmount: makeDecimal(530),
      shippingAmount: makeDecimal(30),
      orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
      reservationExpiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 min from now
    });
  });

  after(async () => {
    await app.close();
  });

  // ----------------------------------------------------------------
  // Test 1: Create checkout session → commission split correctness
  // ----------------------------------------------------------------
  it('POST /api/payments/checkout-session returns clientSecret and correct commission split', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/payments/checkout-session')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId, provider: 'STRIPE', paymentMethodChannel: 'CARD' });

    assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);

    const body = res.body as {
      paymentId: string;
      clientSecret: string;
      sandboxMode: boolean;
      grossAmount: number;
      platformFee: number;
      gatewayFee: number;
      artistNet: number;
      commissionRatePercent: number;
      paymentStatus: string;
    };

    assert.ok(body.paymentId, 'paymentId must be present');
    assert.ok(body.clientSecret, 'clientSecret must be present');
    assert.equal(body.sandboxMode, true, 'Should be sandbox mode (no real Stripe key)');

    // Commission math: gross=500, platform 15%=75, gateway 3%=15, artistNet=500-75-15=410
    assert.equal(body.grossAmount, 500, 'grossAmount must be 500');
    assert.equal(body.platformFee, 75, 'platformFee must be 75 (15% of 500)');
    assert.equal(body.gatewayFee, 15, 'gatewayFee must be 15 (3% of 500)');
    assert.equal(body.artistNet, 410, 'artistNet must be 410');
    assert.equal(body.paymentStatus, 'PENDING', 'Initial status must be PENDING');
  });

  // ----------------------------------------------------------------
  // Test 2: Sandbox settle → idempotent settlement
  // ----------------------------------------------------------------
  it('POST /api/payments/sandbox/settle settles order idempotently', async () => {
    // First settle
    const res1 = await request(app.getHttpServer())
      .post('/api/payments/sandbox/settle')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId });

    assert.equal(
      res1.status,
      200,
      `First settle: expected 200, got ${res1.status}: ${JSON.stringify(res1.body)}`,
    );

    const body1 = res1.body as {
      received: boolean;
      idempotent: boolean;
      paymentStatus: string;
      orderStatus: string;
      grossAmount: number;
      platformFee: number;
      gatewayFee: number;
      artistNet: number;
    };

    assert.equal(body1.received, true, 'received must be true');
    assert.equal(body1.idempotent, false, 'First settlement must NOT be idempotent');
    assert.equal(body1.paymentStatus, 'ESCROW_HELD', 'paymentStatus must be ESCROW_HELD');
    assert.equal(body1.orderStatus, 'PAID', 'orderStatus must be PAID');
    assert.equal(body1.grossAmount, 500);
    assert.equal(body1.platformFee, 75);
    assert.equal(body1.gatewayFee, 15);
    assert.equal(body1.artistNet, 410);

    // Artwork must be SOLD
    const aw = prismaMock.artworks.get(artworkId);
    assert.equal(
      aw?.['status'],
      PrismaArtworkStatus.SOLD,
      'Artwork status must be SOLD after settlement',
    );

    // Second settle → idempotent
    const res2 = await request(app.getHttpServer())
      .post('/api/payments/sandbox/settle')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId });

    assert.equal(
      res2.status,
      200,
      `Second settle: expected 200, got ${res2.status}: ${JSON.stringify(res2.body)}`,
    );

    const body2 = res2.body as { idempotent: boolean; paymentStatus: string };
    assert.equal(body2.idempotent, true, 'Second settlement must be idempotent');
    assert.equal(
      body2.paymentStatus,
      'ESCROW_HELD',
      'paymentStatus unchanged after idempotent call',
    );
  });

  // ----------------------------------------------------------------
  // Test 3: Artist escrow ledger returns correct entry
  // ----------------------------------------------------------------
  it('GET /api/payments/artist/ledger returns ledger entries for artist', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/payments/artist/ledger')
      .set('Authorization', `Bearer ${artistToken}`);

    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);

    const ledger = res.body as Array<{
      paymentId: string;
      orderId: string;
      grossAmount: number;
      platformFee: number;
      gatewayFee: number;
      artistNet: number;
      paymentStatus: string;
      orderStatus: string;
    }>;

    assert.ok(Array.isArray(ledger), 'Ledger must be an array');
    assert.ok(ledger.length >= 1, `Ledger must have at least 1 entry, got ${ledger.length}`);

    const entry = ledger[0]!;
    assert.equal(entry.grossAmount, 500, 'ledger grossAmount must be 500');
    assert.equal(entry.platformFee, 75, 'ledger platformFee must be 75');
    assert.equal(entry.gatewayFee, 15, 'ledger gatewayFee must be 15');
    assert.equal(entry.artistNet, 410, 'ledger artistNet must be 410');
    assert.equal(entry.paymentStatus, 'ESCROW_HELD', 'ledger paymentStatus must be ESCROW_HELD');
  });

  // ----------------------------------------------------------------
  // Test 4: RBAC — CUSTOMER cannot access artist ledger (403)
  // ----------------------------------------------------------------
  it('GET /api/payments/artist/ledger returns 403 for CUSTOMER role', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/payments/artist/ledger')
      .set('Authorization', `Bearer ${customerToken}`);

    assert.equal(res.status, 403, `Expected 403 for CUSTOMER, got ${res.status}`);
  });
});
