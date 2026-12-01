import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ArtworkStatus as PrismaArtworkStatus,
  OrderStatus as PrismaOrderStatus,
  PaymentStatus as PrismaPaymentStatus,
} from '@prisma/client';
import type {
  CheckoutPaymentSessionResponse,
  PaymentLedgerEntryResponse,
  PaymentMethodChannel,
  PaymentProvider,
  WebhookSettlementResult,
} from '@art-gallery/shared';
import { OrderStatus, PaymentStatus, UserRole } from '@art-gallery/shared';
import Stripe from 'stripe';
import { computeCommissionSplit } from '../commerce/pricing-math.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisLockService } from '../redis/redis-lock.service';
import { SearchService } from '../search/search.service';
import { ShippingService } from '../shipping/shipping.service';
import { CreateCheckoutSessionDto } from './dto/payment.dto';

interface HydratedPaymentOrder {
  orderId: string;
  orderNumber: string;
  customerId: string;
  artworkId: string | null;
  subtotalAmount: { toString(): string };
  totalAmount: { toString(): string };
  currency: string;
  orderStatus: string;
  reservationExpiresAt: Date | null;
  items: Array<{
    orderItemId: string;
    artworkId: string;
    artistId: string;
    unitPrice: { toString(): string };
    commissionRatePercent: { toString(): string };
    platformFee: { toString(): string };
    artistNet: { toString(): string };
    artwork: { title: string };
    artist: { payoutAccountId: string | null; kycStatus: string };
  }>;
}

interface HydratedPaymentRow {
  paymentId: string;
  orderId: string;
  customerId: string;
  artworkId: string | null;
  provider: string;
  providerPaymentIntentId: string | null;
  providerWebhookEventId: string | null;
  grossAmount: { toString(): string };
  platformFee: { toString(): string };
  gatewayFee: { toString(): string };
  artistNet: { toString(): string };
  commissionRatePercent: { toString(): string };
  currency: string;
  paymentStatus: string;
  escrowReleasedAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  order: {
    orderNumber: string;
    orderStatus: string;
    items?: Array<{ artwork: { title: string } }>;
  };
  artwork?: { title: string } | null;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripeClient: Stripe | null;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisLockService) private readonly redisLock: RedisLockService,
    @Inject(SearchService) private readonly searchService: SearchService,
    @Optional() @Inject(ShippingService) private readonly shippingService?: ShippingService,
  ) {
    const stripeKey = this.configService.get<string>('STRIPE_SECRET_KEY');
    if (stripeKey && !stripeKey.startsWith('sk_test_your_')) {
      this.stripeClient = new Stripe(stripeKey);
    } else {
      this.stripeClient = null;
      this.logger.log('PaymentsService running with sandbox checkout & webhook verification.');
    }
  }

  async createCheckoutSession(
    customerId: string,
    dto: CreateCheckoutSessionDto,
  ): Promise<CheckoutPaymentSessionResponse> {
    const order = (await this.prisma.order.findUnique({
      where: { orderId: dto.orderId },
      include: {
        items: {
          include: {
            artwork: { select: { title: true } },
            artist: { select: { payoutAccountId: true, kycStatus: true } },
          },
        },
      },
    })) as unknown as HydratedPaymentOrder | null;

    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== customerId) {
      throw new ForbiddenException('You are not authorized to pay for this order.');
    }
    if (order.orderStatus !== OrderStatus.PENDING_PAYMENT) {
      throw new ConflictException(`Order is currently ${order.orderStatus} and cannot be paid.`);
    }
    if (order.reservationExpiresAt && order.reservationExpiresAt <= new Date()) {
      throw new ConflictException('Order reservation has expired; please re-checkout.');
    }

    const provider: PaymentProvider = dto.provider ?? 'STRIPE';
    const paymentMethodChannel: PaymentMethodChannel = dto.paymentMethodChannel ?? 'CARD';

    const grossAmount = Number(order.subtotalAmount.toString());
    const gatewayFeePercent = await this.resolveGatewayFeePercent();
    const totalChargeAmount = Number(order.totalAmount.toString());

    const platformFeeCents = order.items.reduce(
      (sum, item) => sum + Math.round(Number(item.platformFee.toString()) * 100),
      0,
    );
    const platformFee = Number((platformFeeCents / 100).toFixed(2));
    const gatewayFee = Number(
      ((Math.round(grossAmount * 100) * (gatewayFeePercent / 100)) / 100).toFixed(2),
    );
    const artistNet = Number(Math.max(0, grossAmount - platformFee - gatewayFee).toFixed(2));
    const effectiveCommissionPercent =
      grossAmount > 0 ? Number(((platformFee / grossAmount) * 100).toFixed(2)) : 15;

    let providerPaymentIntentId = `${provider === 'RAZORPAY' ? 'order_rzp' : 'pi_sandbox'}_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
    let clientSecret = `cs_sandbox_${randomUUID().replace(/-/g, '')}`;
    let sandboxMode = true;

    if (provider === 'STRIPE' && this.stripeClient) {
      const uniqueArtists = Array.from(new Set(order.items.map((i) => i.artistId)));
      const singleArtistAccount =
        uniqueArtists.length === 1 && order.items[0]?.artist.kycStatus === 'APPROVED'
          ? order.items[0].artist.payoutAccountId
          : null;

      const intent = await this.stripeClient.paymentIntents.create({
        amount: Math.round(totalChargeAmount * 100),
        currency: order.currency.toLowerCase(),
        payment_method_types: this.mapStripeMethodTypes(paymentMethodChannel),
        metadata: {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          paymentMethodChannel,
        },
        transfer_group: order.orderNumber,
        ...(singleArtistAccount
          ? {
              application_fee_amount: platformFeeCents,
              transfer_data: { destination: singleArtistAccount },
            }
          : {}),
      });

      providerPaymentIntentId = intent.id;
      clientSecret = intent.client_secret ?? clientSecret;
      sandboxMode = false;
    }

    const payment = await this.prisma.payment.create({
      data: {
        orderId: order.orderId,
        customerId,
        artworkId: order.artworkId ?? order.items[0]?.artworkId ?? null,
        provider,
        providerPaymentIntentId,
        grossAmount: grossAmount.toFixed(2),
        platformFee: platformFee.toFixed(2),
        gatewayFee: gatewayFee.toFixed(2),
        artistNet: artistNet.toFixed(2),
        commissionRatePercent: effectiveCommissionPercent.toFixed(2),
        currency: order.currency,
        paymentStatus: PrismaPaymentStatus.PENDING,
      },
    });

    return {
      paymentId: payment.paymentId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      provider,
      paymentMethodChannel,
      providerPaymentIntentId,
      clientSecret,
      sandboxMode,
      grossAmount,
      platformFee,
      gatewayFee,
      artistNet,
      commissionRatePercent: effectiveCommissionPercent,
      currency: order.currency,
      paymentStatus: payment.paymentStatus as PaymentStatus,
    };
  }

  async handleStripeWebhook(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): Promise<WebhookSettlementResult> {
    if (!signatureHeader) {
      throw new UnauthorizedException('Missing Stripe-Signature header.');
    }

    const webhookSecret = this.resolveStripeWebhookSecret();
    const verifier = this.stripeClient ?? new Stripe('sk_test_sandbox_verification_only');

    let event: Stripe.Event;
    try {
      event = verifier.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
    } catch {
      throw new UnauthorizedException('Invalid Stripe webhook signature.');
    }

    if (event.type !== 'payment_intent.succeeded' && event.type !== 'checkout.session.completed') {
      throw new BadRequestException(`Unsupported Stripe event type: ${event.type}`);
    }

    const payloadObj = event.data.object as {
      id?: string;
      payment_intent?: string;
      metadata?: { orderId?: string };
    };
    const paymentIntentId = payloadObj.payment_intent ?? payloadObj.id;
    const orderId = payloadObj.metadata?.orderId;

    return this.settlePaymentIdempotently({
      eventId: event.id,
      paymentIntentId,
      orderId,
      provider: 'STRIPE',
    });
  }

  async handleRazorpayWebhook(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): Promise<WebhookSettlementResult> {
    if (!signatureHeader) {
      throw new UnauthorizedException('Missing x-razorpay-signature header.');
    }

    const secret = this.resolveRazorpayWebhookSecret();
    const rawStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const expected = createHmac('sha256', secret).update(rawStr).digest('hex');

    const sigBuf = Buffer.from(signatureHeader, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new UnauthorizedException('Invalid Razorpay webhook signature.');
    }

    const parsed = JSON.parse(rawStr) as {
      id?: string;
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            notes?: { orderId?: string };
          };
        };
      };
    };

    if (parsed.event !== 'payment.captured') {
      throw new BadRequestException(`Unsupported Razorpay event type: ${parsed.event}`);
    }

    const entity = parsed.payload?.payment?.entity;
    const eventId = parsed.id ?? `rzp_evt_${entity?.id ?? randomUUID()}`;
    const paymentIntentId = entity?.order_id ?? entity?.id;
    const orderId = entity?.notes?.orderId;

    return this.settlePaymentIdempotently({
      eventId,
      paymentIntentId,
      orderId,
      provider: 'RAZORPAY',
    });
  }

  async simulateSandboxStripeSettlement(
    customerId: string,
    orderId: string,
  ): Promise<WebhookSettlementResult> {
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';
    if (nodeEnv === 'production' && this.stripeClient !== null) {
      throw new ForbiddenException('Sandbox simulation is disabled in production.');
    }

    const order = await this.prisma.order.findUnique({
      where: { orderId },
      select: { orderId: true, customerId: true, orderStatus: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== customerId) {
      throw new ForbiddenException('You do not own this order.');
    }

    let payment = await this.prisma.payment.findFirst({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
    });

    if (!payment) {
      const session = await this.createCheckoutSession(customerId, {
        orderId,
        provider: 'STRIPE',
        paymentMethodChannel: 'CARD',
      });
      payment = await this.prisma.payment.findUnique({ where: { paymentId: session.paymentId } });
    }

    if (!payment) {
      throw new NotFoundException('Payment session could not be initialized.');
    }

    const eventPayload = JSON.stringify({
      id: `evt_sandbox_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      object: 'event',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: payment.providerPaymentIntentId,
          object: 'payment_intent',
          metadata: { orderId },
        },
      },
    });

    const verifier = new Stripe('sk_test_sandbox_verification_only');
    const header = verifier.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: this.resolveStripeWebhookSecret(),
    });

    return this.handleStripeWebhook(eventPayload, header);
  }

  async settlePaymentIdempotently(params: {
    eventId: string;
    paymentIntentId?: string;
    orderId?: string;
    provider: PaymentProvider;
  }): Promise<WebhookSettlementResult> {
    // 1. Check webhook-event idempotency first
    const existingByEvent = await this.prisma.payment.findUnique({
      where: { providerWebhookEventId: params.eventId },
      include: { order: { select: { orderStatus: true } } },
    });

    if (existingByEvent) {
      return {
        received: true,
        idempotent: true,
        paymentId: existingByEvent.paymentId,
        orderId: existingByEvent.orderId,
        paymentStatus: existingByEvent.paymentStatus as PaymentStatus,
        orderStatus: existingByEvent.order.orderStatus as OrderStatus,
        grossAmount: Number(existingByEvent.grossAmount.toString()),
        platformFee: Number(existingByEvent.platformFee.toString()),
        gatewayFee: Number(existingByEvent.gatewayFee.toString()),
        artistNet: Number(existingByEvent.artistNet.toString()),
      };
    }

    // 2. Locate pending payment by intent ID or orderId
    const targetPayment =
      (params.paymentIntentId
        ? await this.prisma.payment.findUnique({
            where: { providerPaymentIntentId: params.paymentIntentId },
          })
        : null) ??
      (params.orderId
        ? await this.prisma.payment.findFirst({
            where: { orderId: params.orderId },
            orderBy: { createdAt: 'desc' },
          })
        : null);

    if (!targetPayment) {
      throw new NotFoundException('Matching payment record not found for webhook event.');
    }

    if (
      targetPayment.paymentStatus === PaymentStatus.ESCROW_HELD ||
      targetPayment.paymentStatus === PaymentStatus.PAID ||
      targetPayment.paymentStatus === PaymentStatus.RELEASED
    ) {
      const existingOrder = await this.prisma.order.findUnique({
        where: { orderId: targetPayment.orderId },
        select: { orderStatus: true },
      });
      return {
        received: true,
        idempotent: true,
        paymentId: targetPayment.paymentId,
        orderId: targetPayment.orderId,
        paymentStatus: targetPayment.paymentStatus as PaymentStatus,
        orderStatus: (existingOrder?.orderStatus ?? OrderStatus.PAID) as OrderStatus,
        grossAmount: Number(targetPayment.grossAmount.toString()),
        platformFee: Number(targetPayment.platformFee.toString()),
        gatewayFee: Number(targetPayment.gatewayFee.toString()),
        artistNet: Number(targetPayment.artistNet.toString()),
      };
    }

    const order = (await this.prisma.order.findUnique({
      where: { orderId: targetPayment.orderId },
      include: {
        items: {
          include: {
            artwork: { select: { title: true } },
            artist: { select: { payoutAccountId: true, kycStatus: true } },
          },
        },
      },
    })) as unknown as HydratedPaymentOrder | null;

    if (!order) {
      throw new NotFoundException('Order not found for payment settlement.');
    }

    // Recompute/verify commission split deterministically before recording settlement
    const grossAmount = Number(targetPayment.grossAmount.toString());
    const commissionPercent = Number(targetPayment.commissionRatePercent.toString());
    const gatewayFee = Number(targetPayment.gatewayFee.toString());
    const verifiedSplit = computeCommissionSplit(grossAmount, commissionPercent, gatewayFee);

    const now = new Date();
    const settled = await this.prisma.$transaction(async (tx) => {
      const updatedPayment = await tx.payment.update({
        where: { paymentId: targetPayment.paymentId },
        data: {
          provider: params.provider,
          providerWebhookEventId: params.eventId,
          platformFee: verifiedSplit.platformFee.toFixed(2),
          gatewayFee: verifiedSplit.gatewayFee.toFixed(2),
          artistNet: verifiedSplit.artistNet.toFixed(2),
          paymentStatus: PrismaPaymentStatus.ESCROW_HELD,
          paidAt: now,
        },
      });

      const updatedOrder = await tx.order.update({
        where: { orderId: order.orderId },
        data: { orderStatus: PrismaOrderStatus.PAID },
      });

      for (const item of order.items) {
        await tx.artwork.updateMany({
          where: {
            artworkId: item.artworkId,
            status: {
              in: [
                PrismaArtworkStatus.RESERVED,
                PrismaArtworkStatus.AVAILABLE,
                PrismaArtworkStatus.IN_AUCTION,
              ],
            },
          },
          data: { status: PrismaArtworkStatus.SOLD },
        });
      }

      return { updatedPayment, updatedOrder };
    });

    for (const item of order.items) {
      await this.redisLock.forceReleaseLock(`lock:artwork:${item.artworkId}`);
      await this.searchService.syncArtworkById(item.artworkId);
    }

    if (this.shippingService && (this.prisma as unknown as { shipment?: unknown }).shipment) {
      try {
        await this.shippingService.createPostPaymentShipment(order.orderId);
      } catch (err) {
        this.logger.warn(
          `Post-payment shipment auto-creation skipped/failed for order ${order.orderId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    return {
      received: true,
      idempotent: false,
      paymentId: settled.updatedPayment.paymentId,
      orderId: order.orderId,
      paymentStatus: settled.updatedPayment.paymentStatus as PaymentStatus,
      orderStatus: settled.updatedOrder.orderStatus as OrderStatus,
      grossAmount: verifiedSplit.grossAmount,
      platformFee: verifiedSplit.platformFee,
      gatewayFee: verifiedSplit.gatewayFee,
      artistNet: verifiedSplit.artistNet,
    };
  }

  async getArtistEscrowLedger(artistId: string): Promise<PaymentLedgerEntryResponse[]> {
    const payments = (await this.prisma.payment.findMany({
      where: {
        order: {
          items: {
            some: { artistId },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        order: {
          select: {
            orderNumber: true,
            orderStatus: true,
            items: {
              select: {
                artwork: { select: { title: true } },
              },
            },
          },
        },
        artwork: { select: { title: true } },
      },
    })) as unknown as HydratedPaymentRow[];

    return payments.map((p) => this.toLedgerEntry(p));
  }

  async getOrderPayments(
    orderId: string,
    actorId: string,
    actorRole: UserRole,
  ): Promise<PaymentLedgerEntryResponse[]> {
    const order = await this.prisma.order.findUnique({
      where: { orderId },
      select: { customerId: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== actorId && actorRole !== UserRole.ADMIN) {
      throw new ForbiddenException('Not authorized to view payments for this order.');
    }

    const payments = (await this.prisma.payment.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: {
        order: {
          select: {
            orderNumber: true,
            orderStatus: true,
            items: { select: { artwork: { select: { title: true } } } },
          },
        },
        artwork: { select: { title: true } },
      },
    })) as unknown as HydratedPaymentRow[];

    return payments.map((p) => this.toLedgerEntry(p));
  }

  private toLedgerEntry(row: HydratedPaymentRow): PaymentLedgerEntryResponse {
    const fallbackTitle = row.order.items?.[0]?.artwork.title ?? null;
    return {
      paymentId: row.paymentId,
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      customerId: row.customerId,
      artworkId: row.artworkId,
      artworkTitle: row.artwork?.title ?? fallbackTitle,
      provider: row.provider,
      providerPaymentIntentId: row.providerPaymentIntentId,
      providerWebhookEventId: row.providerWebhookEventId,
      grossAmount: Number(row.grossAmount.toString()),
      platformFee: Number(row.platformFee.toString()),
      gatewayFee: Number(row.gatewayFee.toString()),
      artistNet: Number(row.artistNet.toString()),
      commissionRatePercent: Number(row.commissionRatePercent.toString()),
      currency: row.currency,
      paymentStatus: row.paymentStatus as PaymentStatus,
      orderStatus: row.order.orderStatus as OrderStatus,
      escrowReleasedAt: row.escrowReleasedAt ? row.escrowReleasedAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapStripeMethodTypes(channel: PaymentMethodChannel): string[] {
    switch (channel) {
      case 'UPI':
        return ['card', 'link'];
      case 'WALLET':
        return ['card', 'link'];
      case 'NET_BANKING':
        return ['us_bank_account', 'card'];
      case 'CARD':
      default:
        return ['card'];
    }
  }

  private async resolveGatewayFeePercent(): Promise<number> {
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: 'estimated_gateway_fee_percent' },
      });
      if (setting) {
        const parsed = Number(setting.value);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
    } catch {
      // Fallback
    }
    const envVal = Number(this.configService.get<string>('ESTIMATED_GATEWAY_FEE_PERCENT'));
    return Number.isFinite(envVal) && envVal >= 0 ? envVal : 3;
  }

  private resolveStripeWebhookSecret(): string {
    const configured = this.configService.get<string>('STRIPE_WEBHOOK_SECRET');
    if (configured && !configured.startsWith('whsec_your_')) {
      return configured;
    }
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';
    if (nodeEnv === 'production') {
      throw new Error('STRIPE_WEBHOOK_SECRET must be configured in production.');
    }
    return 'whsec_local_dev_sandbox_secret';
  }

  private resolveRazorpayWebhookSecret(): string {
    const configured = this.configService.get<string>('RAZORPAY_WEBHOOK_SECRET');
    if (configured && !configured.startsWith('your_')) {
      return configured;
    }
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';
    if (nodeEnv === 'production') {
      throw new Error('RAZORPAY_WEBHOOK_SECRET must be configured in production.');
    }
    return 'rzp_local_dev_sandbox_secret';
  }
}
