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
import { ShippingModule } from '../src/shipping/shipping.module';

class InMemoryShippingPrismaService {
  readonly users = new Map<string, Record<string, unknown>>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly categories = new Map<string, Record<string, unknown>>();
  readonly addresses = new Map<string, Record<string, unknown>>();
  readonly orders = new Map<string, Record<string, unknown>>();
  readonly orderItems = new Map<string, Record<string, unknown>>();
  readonly payments = new Map<string, Record<string, unknown>>();
  readonly shipments = new Map<string, Record<string, unknown>>();
  readonly platformSettings = new Map<string, { key: string; value: string }>([
    [
      'default_platform_commission_percent',
      { key: 'default_platform_commission_percent', value: '15.00' },
    ],
    ['estimated_gateway_fee_percent', { key: 'estimated_gateway_fee_percent', value: '3.00' }],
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
      return Promise.resolve(this.hydrateOrder(order, include));
    },
    update: ({ where, data }: { where: { orderId: string }; data: Record<string, unknown> }) => {
      const order = this.orders.get(where.orderId);
      if (!order) return Promise.resolve(null);
      Object.assign(order, data);
      return Promise.resolve({ ...order });
    },
  };

  readonly payment = {
    create: ({ data }: { data: Record<string, unknown> }) => {
      const paymentId = randomUUID();
      const payment = {
        paymentId,
        providerWebhookEventId: null,
        escrowReleasedAt: null,
        paidAt: null,
        createdAt: new Date(),
        ...data,
      };
      this.payments.set(paymentId, payment);
      return Promise.resolve({ ...payment });
    },
    update: ({ where, data }: { where: { paymentId?: string }; data: Record<string, unknown> }) => {
      const payment = where.paymentId ? this.payments.get(where.paymentId) : undefined;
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
      if (where.paymentId) payment = this.payments.get(where.paymentId);
      else if (where.providerPaymentIntentId) {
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
    findFirst: ({ where }: { where: { orderId?: string } }) => {
      const matches = Array.from(this.payments.values()).filter(
        (p) => !where.orderId || p['orderId'] === where.orderId,
      );
      return Promise.resolve(matches[0] ? { ...matches[0] } : null);
    },
    findMany: ({ where }: { where: { orderId?: string; paymentStatus?: { in: string[] } } }) => {
      let matches = Array.from(this.payments.values());
      if (where.orderId) matches = matches.filter((p) => p['orderId'] === where.orderId);
      if (where.paymentStatus?.in) {
        matches = matches.filter((p) =>
          where.paymentStatus!.in.includes(p['paymentStatus'] as string),
        );
      }
      return Promise.resolve(matches.map((p) => ({ ...p })));
    },
  };

  readonly shipment = {
    create: ({
      data,
      include,
    }: {
      data: Record<string, unknown>;
      include?: Record<string, unknown>;
    }) => {
      const shipmentId = (data['shipmentId'] as string) ?? randomUUID();
      const now = new Date();
      const row = {
        shipmentId,
        dispatchedAt: null,
        deliveredAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      this.shipments.set(shipmentId, row);
      return Promise.resolve(this.hydrateShipment(row, include));
    },
    update: ({ where, data }: { where: { shipmentId: string }; data: Record<string, unknown> }) => {
      const row = this.shipments.get(where.shipmentId);
      if (!row) return Promise.resolve(null);
      Object.assign(row, data, { updatedAt: new Date() });
      return Promise.resolve({ ...row });
    },
    findUnique: ({
      where,
      include,
    }: {
      where: { shipmentId: string };
      include?: Record<string, unknown>;
    }) => {
      const row = this.shipments.get(where.shipmentId);
      return Promise.resolve(row ? this.hydrateShipment(row, include) : null);
    },
    findFirst: ({
      where,
      include,
    }: {
      where: { orderId?: string; shipmentId?: string; trackingNumber?: string };
      include?: Record<string, unknown>;
    }) => {
      const found = Array.from(this.shipments.values()).find((s) => {
        if (where.orderId && s['orderId'] !== where.orderId) return false;
        if (where.shipmentId && s['shipmentId'] !== where.shipmentId) return false;
        if (where.trackingNumber && s['trackingNumber'] !== where.trackingNumber) return false;
        return true;
      });
      return Promise.resolve(found ? this.hydrateShipment(found, include) : null);
    },
    findMany: ({
      where,
      include,
    }: {
      where: { orderId?: string; order?: { items?: { some: { artistId: string } } } };
      include?: Record<string, unknown>;
    }) => {
      let matches = Array.from(this.shipments.values());
      if (where.orderId) {
        matches = matches.filter((s) => s['orderId'] === where.orderId);
      }
      if (where.order?.items?.some?.artistId) {
        const artistId = where.order.items.some.artistId;
        const artistOrderIds = new Set(
          Array.from(this.orderItems.values())
            .filter((i) => i['artistId'] === artistId)
            .map((i) => i['orderId'] as string),
        );
        matches = matches.filter((s) => artistOrderIds.has(s['orderId'] as string));
      }
      return Promise.resolve(matches.map((s) => this.hydrateShipment(s, include)));
    },
  };

  readonly platformSetting = {
    findUnique: ({ where }: { where: { key: string } }) =>
      Promise.resolve(this.platformSettings.get(where.key) ?? null),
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

  private hydrateOrder(order: Record<string, unknown>, include?: Record<string, unknown>) {
    const out: Record<string, unknown> = { ...order };
    if (include?.customer) {
      const cust = this.users.get(order['customerId'] as string);
      out['customer'] = cust
        ? { fullName: cust['fullName'], email: cust['email'] }
        : { fullName: 'Collector', email: 'collector@test.com' };
    }
    if (include?.shippingAddress) {
      out['shippingAddress'] = this.addresses.get(order['shippingAddressId'] as string) ?? null;
    }
    if (include?.items) {
      out['items'] = Array.from(this.orderItems.values())
        .filter((i) => i['orderId'] === order['orderId'])
        .map((item) => {
          const aw = this.artworks.get(item['artworkId'] as string);
          const artist = this.users.get(item['artistId'] as string);
          return {
            ...item,
            artwork: aw ?? null,
            artist: artist
              ? {
                  fullName: artist['fullName'],
                  email: artist['email'],
                  payoutAccountId: artist['payoutAccountId'],
                  kycStatus: artist['kycStatus'],
                }
              : null,
          };
        });
    }
    if (include?.payments) {
      out['payments'] = Array.from(this.payments.values()).filter(
        (p) => p['orderId'] === order['orderId'],
      );
    }
    return out;
  }

  private hydrateShipment(row: Record<string, unknown>, include?: Record<string, unknown>) {
    const out: Record<string, unknown> = { ...row };
    if (include?.order) {
      const order = this.orders.get(row['orderId'] as string);
      out['order'] = order
        ? this.hydrateOrder(order, {
            customer: true,
            shippingAddress: true,
            items: true,
            payments: true,
          })
        : null;
    }
    return out;
  }
}

function makeDecimal(val: number) {
  return { toString: () => val.toFixed(2) };
}

describe('Prompt 10 — Post-Payment Shipping, Tracking Webhooks & PDF Certificates', () => {
  let app: INestApplication;
  let prismaMock: InMemoryShippingPrismaService;

  let customerToken: string;
  let artistToken: string;
  let orderId: string;
  let shipmentId: string;

  before(async () => {
    prismaMock = new InMemoryShippingPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        RedisModule,
        MediaModule,
        SearchModule,
        AuthModule,
        PaymentsModule,
        ShippingModule,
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

    const custReg = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Clara Collector',
        email: `ship-cust-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
      });
    assert.equal(custReg.status, 201);
    const custBody = custReg.body as { accessToken: string; user: { userId: string } };
    customerToken = custBody.accessToken;

    const artReg = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Julian Atelier',
        email: `ship-art-${randomUUID().slice(0, 8)}@test.com`,
        password: 'Password@123',
        artistBio: 'Oil painter & sculptor',
        portfolioUrls: ['https://example.com/julian'],
      });
    assert.equal(artReg.status, 201);
    const artBody = artReg.body as { accessToken: string; user: { userId: string } };
    artistToken = artBody.accessToken;

    const artistUser = prismaMock.users.get(artBody.user.userId);
    if (artistUser) {
      artistUser['kycStatus'] = PrismaKycStatus.APPROVED;
      artistUser['payoutAccountId'] = 'acct_ship_artist';
    }

    const addressId = randomUUID();
    prismaMock.addresses.set(addressId, {
      addressId,
      recipientName: 'Clara Collector',
      line1: '742 Gallery Way',
      line2: 'Suite 4B',
      city: 'New York',
      stateProvince: 'NY',
      postalCode: '10011',
      countryCode: 'US',
    });

    const artworkId = randomUUID();
    prismaMock.artworks.set(artworkId, {
      artworkId,
      artistId: artBody.user.userId,
      title: 'Midnight Nocturne',
      slug: 'midnight-nocturne',
      medium: 'Oil on Linen',
      status: PrismaArtworkStatus.RESERVED,
      pricingMode: PrismaPricingMode.FIXED,
      listPrice: makeDecimal(1200),
      commissionRatePercent: makeDecimal(15),
      widthCm: makeDecimal(110),
      heightCm: makeDecimal(85),
      depthCm: makeDecimal(4),
      yearCreated: 2025,
      editionInfo: '1 of 1 Original',
      provenance: 'Direct from artist studio',
      orientation: PrismaOrientation.LANDSCAPE,
      currency: 'USD',
    });

    orderId = randomUUID();
    const orderItemId = randomUUID();
    prismaMock.orderItems.set(orderItemId, {
      orderItemId,
      orderId,
      artworkId,
      artistId: artBody.user.userId,
      unitPrice: makeDecimal(1200),
      commissionRatePercent: makeDecimal(15),
      platformFee: makeDecimal(180),
      artistNet: makeDecimal(984),
      framingCratingFee: makeDecimal(120),
      includeFraming: true,
      includeCrating: true,
    });

    prismaMock.orders.set(orderId, {
      orderId,
      orderNumber: 'ORD-SHIP-1001',
      customerId: custBody.user.userId,
      shippingAddressId: addressId,
      artworkId,
      currency: 'USD',
      subtotalAmount: makeDecimal(1200),
      shippingAmount: makeDecimal(95),
      totalAmount: makeDecimal(1415),
      orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
      reservationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });
  });

  after(async () => {
    await app.close();
  });

  it('auto-creates insured sandbox shipping label & packing guidelines after payment settlement', async () => {
    const settleRes = await request(app.getHttpServer())
      .post('/api/payments/sandbox/settle')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId });

    assert.equal(settleRes.status, 200, `Expected 200, got ${JSON.stringify(settleRes.body)}`);

    const queueRes = await request(app.getHttpServer())
      .get('/api/shipments/artist/queue')
      .set('Authorization', `Bearer ${artistToken}`);

    assert.equal(queueRes.status, 200);
    const shipments = queueRes.body as Array<{
      shipmentId: string;
      orderId: string;
      trackingNumber: string;
      shippingStatus: string;
      insuredValue: number;
      packingGuidelines: Array<{ artworkTitle: string; cratingRequired: boolean }>;
      coaPdfUrl: string;
      invoicePdfUrl: string;
      labelUrl: string;
    }>;

    assert.equal(shipments.length, 1);
    const s = shipments[0]!;
    shipmentId = s.shipmentId;

    assert.equal(s.orderId, orderId);
    assert.equal(s.shippingStatus, 'LABEL_CREATED');
    assert.equal(s.insuredValue, 1200);
    assert.ok(s.trackingNumber.startsWith('TRK-'));
    assert.equal(s.packingGuidelines[0]?.artworkTitle, 'Midnight Nocturne');
    assert.equal(s.packingGuidelines[0]?.cratingRequired, true);
    assert.ok(s.coaPdfUrl.endsWith('/coa.pdf'));
    assert.ok(s.invoicePdfUrl.endsWith('/invoice.pdf'));
    assert.ok(s.labelUrl.endsWith('/label.pdf'));
  });

  it('updates tracking timeline via signed webhook and releases escrow upon DELIVERED', async () => {
    // Reject unsigned courier webhook
    const badSig = await request(app.getHttpServer())
      .post('/api/shipments/webhooks/courier')
      .send({ shipmentId, status: 'IN_TRANSIT' });
    assert.equal(badSig.status, 401);

    // Advance to IN_TRANSIT
    const transitRes = await request(app.getHttpServer())
      .post(`/api/shipments/${shipmentId}/sandbox/track`)
      .set('Authorization', `Bearer ${artistToken}`)
      .send({ status: 'IN_TRANSIT', location: 'Newark Fine-Art Hub' });

    assert.equal(transitRes.status, 200);
    const transitBody = transitRes.body as {
      shippingStatus: string;
      orderStatus: string;
      escrowReleased: boolean;
    };
    assert.equal(transitBody.shippingStatus, 'IN_TRANSIT');
    assert.equal(transitBody.orderStatus, 'SHIPPED');
    assert.equal(transitBody.escrowReleased, false);

    // Advance to DELIVERED -> triggers escrow payout release
    const deliveredRes = await request(app.getHttpServer())
      .post(`/api/shipments/${shipmentId}/sandbox/track`)
      .set('Authorization', `Bearer ${artistToken}`)
      .send({ status: 'DELIVERED' });

    assert.equal(deliveredRes.status, 200);
    const deliveredBody = deliveredRes.body as {
      shippingStatus: string;
      orderStatus: string;
      escrowReleased: boolean;
      releasedPaymentIds: string[];
    };
    assert.equal(deliveredBody.shippingStatus, 'DELIVERED');
    assert.equal(deliveredBody.orderStatus, 'DELIVERED');
    assert.equal(deliveredBody.escrowReleased, true);
    assert.equal(deliveredBody.releasedPaymentIds.length, 1);

    // Verify customer order timeline shows all 3 tracking events
    const orderShipRes = await request(app.getHttpServer())
      .get(`/api/shipments/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(orderShipRes.status, 200);
    const orderShipments = orderShipRes.body as Array<{ trackingEvents: unknown[] }>;
    assert.equal(orderShipments[0]?.trackingEvents.length, 3);
  });

  it('issues downloadable PDF Certificate of Authenticity, Invoice, and Insured Label with RBAC', async () => {
    const coaRes = await request(app.getHttpServer())
      .get(`/api/shipments/${shipmentId}/coa.pdf`)
      .set('Authorization', `Bearer ${customerToken}`)
      .buffer(true);

    assert.equal(coaRes.status, 200);
    assert.match(coaRes.headers['content-type'] ?? '', /application\/pdf/);
    const coaText = Buffer.from(coaRes.body as Buffer).toString('utf8');
    assert.ok(coaText.startsWith('%PDF-1.4'));
    assert.ok(coaText.includes('CERTIFICATE OF AUTHENTICITY'));
    assert.ok(coaText.includes('Midnight Nocturne'));

    const invRes = await request(app.getHttpServer())
      .get(`/api/shipments/${shipmentId}/invoice.pdf`)
      .set('Authorization', `Bearer ${customerToken}`)
      .buffer(true);

    assert.equal(invRes.status, 200);
    const invText = Buffer.from(invRes.body as Buffer).toString('utf8');
    assert.ok(invText.startsWith('%PDF-1.4'));
    assert.ok(invText.includes('TAX INVOICE'));
    assert.ok(invText.includes('ORD-SHIP-1001'));

    // Customer cannot download artist's shipping label (403)
    const custLabelRes = await request(app.getHttpServer())
      .get(`/api/shipments/${shipmentId}/label.pdf`)
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(custLabelRes.status, 403);

    // Artist can download insured shipping label
    const artistLabelRes = await request(app.getHttpServer())
      .get(`/api/shipments/${shipmentId}/label.pdf`)
      .set('Authorization', `Bearer ${artistToken}`)
      .buffer(true);
    assert.equal(artistLabelRes.status, 200);
    const labelText = Buffer.from(artistLabelRes.body as Buffer).toString('utf8');
    assert.ok(labelText.startsWith('%PDF-1.4'));
    assert.ok(labelText.includes('INSURED FINE-ART SHIPPING LABEL'));
  });
});
