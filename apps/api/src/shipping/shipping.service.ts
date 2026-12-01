import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  OrderStatus as PrismaOrderStatus,
  PaymentStatus as PrismaPaymentStatus,
  ShippingStatus as PrismaShippingStatus,
} from '@prisma/client';
import type {
  PackingGuidelineSummary,
  ShipmentResponse,
  TrackingEventEntry,
  TrackingWebhookResult,
} from '@art-gallery/shared';
import { OrderStatus, PaymentStatus, ShippingStatus, UserRole } from '@art-gallery/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CreateShipmentLabelDto, SimulateTrackingEventDto } from './dto/shipping.dto';
import {
  buildCertificateOfAuthenticityPdf,
  buildFineArtInvoicePdf,
  buildInsuredShippingLabelPdf,
} from './pdf-generator.util';

interface HydratedShippingOrder {
  orderId: string;
  orderNumber: string;
  customerId: string;
  currency: string;
  subtotalAmount: { toString(): string };
  shippingAmount: { toString(): string };
  totalAmount: { toString(): string };
  orderStatus: string;
  customer: {
    fullName: string;
    email: string;
  };
  shippingAddress: {
    recipientName: string;
    line1: string;
    line2: string | null;
    city: string;
    stateProvince: string;
    postalCode: string;
    countryCode: string;
  } | null;
  items: Array<{
    orderItemId: string;
    artworkId: string;
    artistId: string;
    unitPrice: { toString(): string };
    framingCratingFee: { toString(): string };
    includeFraming: boolean;
    includeCrating: boolean;
    artwork: {
      title: string;
      medium: string;
      widthCm: { toString(): string };
      heightCm: { toString(): string };
      depthCm: { toString(): string } | null;
      yearCreated: number | null;
      editionInfo: string | null;
      provenance: string | null;
    };
    artist: {
      fullName: string;
      email: string;
    };
  }>;
  payments?: Array<{
    paymentId: string;
    paymentStatus: string;
  }>;
}

interface HydratedShipmentRow {
  shipmentId: string;
  orderId: string;
  carrier: string;
  serviceLevel: string | null;
  trackingNumber: string | null;
  labelUrl: string | null;
  insuredValue: { toString(): string };
  shippingStatus: string;
  packingGuidelinesSentAt: Date | null;
  coaPdfUrl: string | null;
  invoicePdfUrl: string | null;
  dispatchedAt: Date | null;
  deliveredAt: Date | null;
  trackingEvents: unknown;
  createdAt: Date;
  updatedAt: Date;
  order: HydratedShippingOrder;
}

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async createPostPaymentShipment(
    orderId: string,
    dto?: CreateShipmentLabelDto,
  ): Promise<ShipmentResponse> {
    const existing = (await this.prisma.shipment.findFirst({
      where: { orderId },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow | null;

    if (existing) {
      return this.toShipmentResponse(existing);
    }

    const order = (await this.prisma.order.findUnique({
      where: { orderId },
      include: {
        customer: { select: { fullName: true, email: true } },
        shippingAddress: true,
        items: {
          include: {
            artwork: {
              select: {
                title: true,
                medium: true,
                widthCm: true,
                heightCm: true,
                depthCm: true,
                yearCreated: true,
                editionInfo: true,
                provenance: true,
              },
            },
            artist: { select: { fullName: true, email: true } },
          },
        },
        payments: { select: { paymentId: true, paymentStatus: true } },
      },
    })) as unknown as HydratedShippingOrder | null;

    if (!order) {
      throw new NotFoundException('Order not found for shipment creation.');
    }
    if (
      order.orderStatus === OrderStatus.PENDING_PAYMENT ||
      order.orderStatus === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        `Cannot create shipment for order in ${order.orderStatus} state.`,
      );
    }

    const shipmentId = randomUUID();
    const provider = dto?.provider ?? this.resolveShippingProvider();
    const carrier =
      dto?.carrier ?? (provider === 'SHIPROCKET' ? 'BlueDart Fine Art' : 'FedEx Fine Art');
    const serviceLevel = dto?.serviceLevel ?? 'Insured Priority Art Freight';
    const trackingNumber = `TRK-${provider.slice(0, 3)}-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;

    const insuredValue = Number(order.subtotalAmount.toString());
    const now = new Date();
    const initialEvents: TrackingEventEntry[] = [
      {
        status: ShippingStatus.LABEL_CREATED,
        location: 'Artist Studio Origin',
        description: `Insured fine-art shipping label (${carrier}) generated and packing guidelines dispatched to artist.`,
        occurredAt: now.toISOString(),
      },
    ];

    const created = (await this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.create({
        data: {
          shipmentId,
          orderId: order.orderId,
          carrier,
          serviceLevel,
          trackingNumber,
          labelUrl: `/api/shipments/${shipmentId}/label.pdf`,
          insuredValue: insuredValue.toFixed(2),
          shippingStatus: PrismaShippingStatus.LABEL_CREATED,
          packingGuidelinesSentAt: now,
          coaPdfUrl: `/api/shipments/${shipmentId}/coa.pdf`,
          invoicePdfUrl: `/api/shipments/${shipmentId}/invoice.pdf`,
          trackingEvents: initialEvents as unknown as object,
        },
        include: this.shipmentOrderInclude(),
      });

      if (order.orderStatus === OrderStatus.PAID) {
        await tx.order.update({
          where: { orderId: order.orderId },
          data: { orderStatus: PrismaOrderStatus.PROCESSING },
        });
      }

      return shipment;
    })) as unknown as HydratedShipmentRow;

    this.logger.log(
      `Dispatched packing guidelines & insured label ${trackingNumber} for order ${order.orderNumber}.`,
    );

    return this.toShipmentResponse(created);
  }

  async createLabelAuthorized(
    orderId: string,
    actorId: string,
    actorRole: UserRole,
    dto: CreateShipmentLabelDto,
  ): Promise<ShipmentResponse> {
    const order = (await this.prisma.order.findUnique({
      where: { orderId },
      include: { items: { select: { artistId: true } } },
    })) as unknown as { customerId: string; items: Array<{ artistId: string }> } | null;

    if (!order) throw new NotFoundException('Order not found.');
    const isArtistOnOrder = order.items.some((i) => i.artistId === actorId);
    if (actorRole !== UserRole.ADMIN && !isArtistOnOrder) {
      throw new ForbiddenException(
        'Only the fulfilling artist or admin can create shipping labels.',
      );
    }

    return this.createPostPaymentShipment(orderId, dto);
  }

  async ingestCourierWebhook(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): Promise<TrackingWebhookResult> {
    if (!signatureHeader) {
      throw new UnauthorizedException('Missing x-shippo-signature header.');
    }

    const secret = this.resolveWebhookSecret();
    const rawStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const expected = createHmac('sha256', secret).update(rawStr).digest('hex');

    const sigBuf = Buffer.from(signatureHeader, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new UnauthorizedException('Invalid courier webhook signature.');
    }

    const payload = JSON.parse(rawStr) as {
      shipmentId?: string;
      trackingNumber?: string;
      status?: ShippingStatus;
      location?: string;
      description?: string;
      occurredAt?: string;
    };

    if (!payload.status || !Object.values(ShippingStatus).includes(payload.status)) {
      throw new BadRequestException('Invalid or missing tracking status in webhook payload.');
    }

    const shipment = (await this.prisma.shipment.findFirst({
      where: payload.shipmentId
        ? { shipmentId: payload.shipmentId }
        : { trackingNumber: payload.trackingNumber ?? '' },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow | null;

    if (!shipment) {
      throw new NotFoundException('Shipment not found for tracking webhook.');
    }

    const nextStatus = payload.status;
    const now = new Date();
    const existingEvents = this.parseTrackingEvents(shipment.trackingEvents);
    const newEvent: TrackingEventEntry = {
      status: nextStatus,
      location: payload.location ?? this.defaultLocationForStatus(nextStatus),
      description: payload.description ?? this.defaultDescriptionForStatus(nextStatus),
      occurredAt: payload.occurredAt ?? now.toISOString(),
    };

    const nextOrderStatus = this.mapShippingToOrderStatus(nextStatus);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.shipment.update({
        where: { shipmentId: shipment.shipmentId },
        data: {
          shippingStatus: nextStatus as unknown as PrismaShippingStatus,
          dispatchedAt:
            shipment.dispatchedAt ??
            (nextStatus === ShippingStatus.IN_TRANSIT ||
            nextStatus === ShippingStatus.OUT_FOR_DELIVERY
              ? now
              : null),
          deliveredAt: nextStatus === ShippingStatus.DELIVERED ? now : shipment.deliveredAt,
          trackingEvents: [...existingEvents, newEvent] as unknown as object,
        },
      });

      await tx.order.update({
        where: { orderId: shipment.orderId },
        data: { orderStatus: nextOrderStatus as unknown as PrismaOrderStatus },
      });

      const releasedPaymentIds: string[] = [];
      if (nextStatus === ShippingStatus.DELIVERED) {
        const heldPayments = await tx.payment.findMany({
          where: {
            orderId: shipment.orderId,
            paymentStatus: {
              in: [PrismaPaymentStatus.ESCROW_HELD, PrismaPaymentStatus.PAID],
            },
          },
        });

        for (const pay of heldPayments) {
          await tx.payment.update({
            where: { paymentId: pay.paymentId },
            data: {
              paymentStatus: PrismaPaymentStatus.RELEASED,
              escrowReleasedAt: now,
            },
          });
          releasedPaymentIds.push(pay.paymentId);
        }
      }

      return { releasedPaymentIds };
    });

    return {
      received: true,
      shipmentId: shipment.shipmentId,
      orderId: shipment.orderId,
      shippingStatus: nextStatus,
      orderStatus: nextOrderStatus,
      escrowReleased: result.releasedPaymentIds.length > 0,
      releasedPaymentIds: result.releasedPaymentIds,
    };
  }

  async simulateSandboxTrackingUpdate(
    shipmentId: string,
    actorId: string,
    actorRole: UserRole,
    dto: SimulateTrackingEventDto,
  ): Promise<TrackingWebhookResult> {
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';
    const token = this.configService.get<string>('SHIPPO_API_TOKEN');
    if (nodeEnv === 'production' && token && !token.startsWith('shippo_test_your_')) {
      throw new ForbiddenException('Sandbox tracking simulation is disabled in production.');
    }

    const shipment = (await this.prisma.shipment.findUnique({
      where: { shipmentId },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow | null;

    if (!shipment) throw new NotFoundException('Shipment not found.');
    this.assertArtistOrAdmin(shipment, actorId, actorRole);

    const payload = JSON.stringify({
      shipmentId: shipment.shipmentId,
      trackingNumber: shipment.trackingNumber,
      status: dto.status,
      location: dto.location,
      description: dto.description,
      occurredAt: new Date().toISOString(),
    });

    const sig = createHmac('sha256', this.resolveWebhookSecret()).update(payload).digest('hex');
    return this.ingestCourierWebhook(payload, sig);
  }

  async getOrderShipments(
    orderId: string,
    actorId: string,
    actorRole: UserRole,
  ): Promise<ShipmentResponse[]> {
    const order = (await this.prisma.order.findUnique({
      where: { orderId },
      include: { items: { select: { artistId: true } } },
    })) as unknown as { customerId: string; items: Array<{ artistId: string }> } | null;

    if (!order) throw new NotFoundException('Order not found.');
    const isArtist = order.items.some((i) => i.artistId === actorId);
    if (actorRole !== UserRole.ADMIN && order.customerId !== actorId && !isArtist) {
      throw new ForbiddenException('Not authorized to view shipments for this order.');
    }

    const shipments = (await this.prisma.shipment.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow[];

    return shipments.map((s) => this.toShipmentResponse(s));
  }

  async getArtistShippingQueue(artistId: string): Promise<ShipmentResponse[]> {
    const shipments = (await this.prisma.shipment.findMany({
      where: {
        order: {
          items: { some: { artistId } },
        },
      },
      orderBy: { createdAt: 'desc' },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow[];

    return shipments.map((s) => this.toShipmentResponse(s));
  }

  async generateDocumentPdf(
    shipmentId: string,
    docType: 'coa' | 'invoice' | 'label',
    actorId: string,
    actorRole: UserRole,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const shipment = (await this.prisma.shipment.findUnique({
      where: { shipmentId },
      include: this.shipmentOrderInclude(),
    })) as unknown as HydratedShipmentRow | null;

    if (!shipment) throw new NotFoundException('Shipment not found.');

    if (docType === 'label') {
      this.assertArtistOrAdmin(shipment, actorId, actorRole);
    } else {
      this.assertOrderParticipantOrAdmin(shipment, actorId, actorRole);
    }

    const order = shipment.order;
    const issuedDate = (shipment.createdAt ?? new Date()).toISOString().slice(0, 10);

    if (docType === 'coa') {
      const serial = `COA-${order.orderNumber}-${shipment.shipmentId.slice(0, 8).toUpperCase()}`;
      const buffer = buildCertificateOfAuthenticityPdf({
        certificateSerial: serial,
        orderNumber: order.orderNumber,
        issuedAt: issuedDate,
        buyerName: order.customer.fullName,
        items: order.items.map((item) => ({
          title: item.artwork.title,
          artistName: item.artist.fullName,
          medium: item.artwork.medium,
          dimensionsCm: `${item.artwork.widthCm.toString()} x ${item.artwork.heightCm.toString()}${
            item.artwork.depthCm ? ` x ${item.artwork.depthCm.toString()}` : ''
          } cm`,
          yearCreated: item.artwork.yearCreated,
          editionInfo: item.artwork.editionInfo,
          provenanceNote: item.artwork.provenance,
        })),
      });
      return { filename: `${serial}.pdf`, buffer };
    }

    if (docType === 'invoice') {
      const invoiceNumber = `INV-${order.orderNumber}`;
      const latestPayStatus = order.payments?.[0]?.paymentStatus ?? PaymentStatus.ESCROW_HELD;
      const buffer = buildFineArtInvoicePdf({
        invoiceNumber,
        orderNumber: order.orderNumber,
        issuedAt: issuedDate,
        buyerName: order.customer.fullName,
        buyerEmail: order.customer.email,
        currency: order.currency,
        subtotalAmount: Number(order.subtotalAmount.toString()),
        shippingAmount: Number(order.shippingAmount.toString()),
        totalAmount: Number(order.totalAmount.toString()),
        paymentStatus: latestPayStatus,
        items: order.items.map((item) => ({
          title: item.artwork.title,
          artistName: item.artist.fullName,
          unitPrice: Number(item.unitPrice.toString()),
          framingCratingFee: Number(item.framingCratingFee.toString()),
        })),
      });
      return { filename: `${invoiceNumber}.pdf`, buffer };
    }

    const addr = order.shippingAddress;
    const formattedAddress = addr
      ? `${addr.line1}${addr.line2 ? `, ${addr.line2}` : ''}, ${addr.city}, ${addr.stateProvince} ${addr.postalCode}, ${addr.countryCode}`
      : 'Collector Registered Address';

    const buffer = buildInsuredShippingLabelPdf({
      shipmentId: shipment.shipmentId,
      orderNumber: order.orderNumber,
      carrier: shipment.carrier,
      serviceLevel: shipment.serviceLevel ?? 'Insured Fine-Art Priority',
      trackingNumber: shipment.trackingNumber ?? 'PENDING',
      insuredValue: Number(shipment.insuredValue.toString()),
      currency: order.currency,
      recipientName: addr?.recipientName ?? order.customer.fullName,
      recipientAddress: formattedAddress,
      artworkTitles: order.items.map((i) => i.artwork.title),
    });

    return {
      filename: `LABEL-${order.orderNumber}.pdf`,
      buffer,
    };
  }

  private toShipmentResponse(row: HydratedShipmentRow): ShipmentResponse {
    const packingGuidelines: PackingGuidelineSummary[] = (row.order?.items ?? []).map((item) => {
      const width = Number(item.artwork.widthCm.toString());
      const height = Number(item.artwork.heightCm.toString());
      const cratingRequired = item.includeCrating || width >= 100 || height >= 100;
      const instructions = [
        'Wrap artwork surface in acid-free glassine paper (never bubble wrap directly against paint).',
        'Apply rigid foam corner protectors to all four edges.',
        cratingRequired
          ? 'Place inside custom ISPM-15 foam-lined wooden art crate with shock-absorbing suspension.'
          : 'Double-wall corrugated fine-art box with 5 cm high-density foam perimeter.',
        'Attach insured fine-art label on top face and seal Certificate of Authenticity inside waterproof pouch.',
      ];

      return {
        artworkId: item.artworkId,
        artworkTitle: item.artwork.title,
        dimensionsCm: `${width} x ${height} cm`,
        cratingRequired,
        framingIncluded: item.includeFraming,
        instructions,
      };
    });

    return {
      shipmentId: row.shipmentId,
      orderId: row.orderId,
      orderNumber: row.order?.orderNumber ?? '',
      carrier: row.carrier,
      serviceLevel: row.serviceLevel,
      trackingNumber: row.trackingNumber,
      labelUrl: row.labelUrl,
      insuredValue: Number(row.insuredValue.toString()),
      shippingStatus: row.shippingStatus as ShippingStatus,
      packingGuidelinesSentAt: row.packingGuidelinesSentAt
        ? row.packingGuidelinesSentAt.toISOString()
        : null,
      packingGuidelines,
      coaPdfUrl: row.coaPdfUrl,
      invoicePdfUrl: row.invoicePdfUrl,
      dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
      deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
      trackingEvents: this.parseTrackingEvents(row.trackingEvents),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private parseTrackingEvents(raw: unknown): TrackingEventEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw as TrackingEventEntry[];
  }

  private mapShippingToOrderStatus(status: ShippingStatus): OrderStatus {
    switch (status) {
      case ShippingStatus.PENDING_PACKING:
      case ShippingStatus.LABEL_CREATED:
        return OrderStatus.PROCESSING;
      case ShippingStatus.IN_TRANSIT:
      case ShippingStatus.OUT_FOR_DELIVERY:
        return OrderStatus.SHIPPED;
      case ShippingStatus.DELIVERED:
        return OrderStatus.DELIVERED;
      case ShippingStatus.DISPUTED:
        return OrderStatus.DISPUTED;
    }
  }

  private defaultLocationForStatus(status: ShippingStatus): string {
    switch (status) {
      case ShippingStatus.IN_TRANSIT:
        return 'Regional Fine-Art Transit Hub';
      case ShippingStatus.OUT_FOR_DELIVERY:
        return 'Destination City Courier Facility';
      case ShippingStatus.DELIVERED:
        return 'Collector Delivery Address';
      default:
        return 'Origin Facility';
    }
  }

  private defaultDescriptionForStatus(status: ShippingStatus): string {
    switch (status) {
      case ShippingStatus.IN_TRANSIT:
        return 'Insured fine-art parcel picked up and in transit.';
      case ShippingStatus.OUT_FOR_DELIVERY:
        return 'Artwork is out for white-glove signature delivery.';
      case ShippingStatus.DELIVERED:
        return 'Delivered with collector signature; escrow payout released to artist.';
      case ShippingStatus.DISPUTED:
        return 'Delivery exception / dispute flagged.';
      default:
        return `Shipment status updated to ${status}.`;
    }
  }

  private assertArtistOrAdmin(
    shipment: HydratedShipmentRow,
    actorId: string,
    actorRole: UserRole,
  ): void {
    const isArtist = shipment.order.items.some((i) => i.artistId === actorId);
    if (actorRole !== UserRole.ADMIN && !isArtist) {
      throw new ForbiddenException('Only the fulfilling artist or admin can perform this action.');
    }
  }

  private assertOrderParticipantOrAdmin(
    shipment: HydratedShipmentRow,
    actorId: string,
    actorRole: UserRole,
  ): void {
    const isArtist = shipment.order.items.some((i) => i.artistId === actorId);
    if (actorRole !== UserRole.ADMIN && shipment.order.customerId !== actorId && !isArtist) {
      throw new ForbiddenException('Not authorized to access documents for this shipment.');
    }
  }

  private shipmentOrderInclude() {
    return {
      order: {
        include: {
          customer: { select: { fullName: true, email: true } },
          shippingAddress: true,
          items: {
            include: {
              artwork: {
                select: {
                  title: true,
                  medium: true,
                  widthCm: true,
                  heightCm: true,
                  depthCm: true,
                  yearCreated: true,
                  editionInfo: true,
                  provenance: true,
                },
              },
              artist: { select: { fullName: true, email: true } },
            },
          },
          payments: { select: { paymentId: true, paymentStatus: true } },
        },
      },
    };
  }

  private resolveShippingProvider(): 'SHIPPO' | 'SHIPROCKET' | 'EASYPOST' {
    const raw = (this.configService.get<string>('SHIPPING_PROVIDER') ?? 'shippo').toUpperCase();
    if (raw === 'SHIPROCKET' || raw === 'EASYPOST') return raw;
    return 'SHIPPO';
  }

  private resolveWebhookSecret(): string {
    const configured = this.configService.get<string>('SHIPPO_WEBHOOK_SECRET');
    if (configured && !configured.startsWith('your_')) {
      return configured;
    }
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';
    if (nodeEnv === 'production') {
      throw new Error('SHIPPO_WEBHOOK_SECRET must be configured in production.');
    }
    return 'shippo_local_dev_sandbox_secret';
  }
}
