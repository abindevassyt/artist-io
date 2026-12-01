import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArtworkStatus as PrismaArtworkStatus,
  DisputeStatus as PrismaDisputeStatus,
  KycStatus as PrismaKycStatus,
  OrderStatus as PrismaOrderStatus,
  PaymentStatus as PrismaPaymentStatus,
  ShippingStatus as PrismaShippingStatus,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import type {
  AdminArtistQueueItem,
  AdminArtworkQueueItem,
  AdminCategoryNode,
  AdminCommissionConfigResponse,
  AdminDisputeResponse,
  PaymentLedgerEntryResponse,
} from '@art-gallery/shared';
import {
  ArtworkStatus,
  DisputeStatus,
  KycStatus,
  OrderStatus,
  PaymentStatus,
  PricingMode,
  TaxonomyAxis,
  UserRole,
} from '@art-gallery/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../search/search.service';
import {
  CreateCategoryDto,
  EscrowOverrideDto,
  ModerateArtworkDto,
  OpenDisputeDto,
  ResolveDisputeDto,
  UpdateArtistKycDto,
  UpdateCategoryDto,
  UpdateGlobalCommissionDto,
} from './dto/admin.dto';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

@Injectable()
export class AdminService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SearchService) private readonly searchService: SearchService,
  ) {}

  // ===========================================================================
  // Workspace 1: Artist KYC & Artwork Originality Queue
  // ===========================================================================

  async listArtistsQueue(kycStatus?: KycStatus): Promise<AdminArtistQueueItem[]> {
    const users = await this.prisma.user.findMany({
      where: {
        role: PrismaUserRole.ARTIST,
        ...(kycStatus ? { kycStatus: kycStatus as unknown as PrismaKycStatus } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        _count: { select: { artworks: true } },
      },
    });

    return users.map((u) => ({
      userId: u.userId,
      fullName: u.fullName,
      email: u.email,
      kycStatus: u.kycStatus as KycStatus,
      artistBio: u.artistBio,
      portfolioUrls: u.portfolioUrls,
      payoutAccountId: u.payoutAccountId,
      artworkCount: (u as unknown as { _count?: { artworks?: number } })._count?.artworks ?? 0,
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async updateArtistKyc(userId: string, dto: UpdateArtistKycDto): Promise<AdminArtistQueueItem> {
    const existing = await this.prisma.user.findUnique({ where: { userId } });
    if (!existing || existing.role !== PrismaUserRole.ARTIST) {
      throw new NotFoundException('Artist account not found.');
    }

    const updated = await this.prisma.user.update({
      where: { userId },
      data: {
        kycStatus: dto.kycStatus as unknown as PrismaKycStatus,
        ...(dto.payoutAccountId !== undefined
          ? { payoutAccountId: dto.payoutAccountId }
          : dto.kycStatus === KycStatus.APPROVED && !existing.payoutAccountId
            ? { payoutAccountId: `acct_kyc_${userId.slice(0, 8)}` }
            : {}),
      },
      include: { _count: { select: { artworks: true } } },
    });

    return {
      userId: updated.userId,
      fullName: updated.fullName,
      email: updated.email,
      kycStatus: updated.kycStatus as KycStatus,
      artistBio: updated.artistBio,
      portfolioUrls: updated.portfolioUrls,
      payoutAccountId: updated.payoutAccountId,
      artworkCount:
        (updated as unknown as { _count?: { artworks?: number } })._count?.artworks ?? 0,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async listArtworksModerationQueue(status?: ArtworkStatus): Promise<AdminArtworkQueueItem[]> {
    const artworks = await this.prisma.artwork.findMany({
      where: status ? { status: status as unknown as PrismaArtworkStatus } : {},
      orderBy: [{ createdAt: 'desc' }],
      include: {
        artist: { select: { fullName: true } },
        primaryCategory: { select: { name: true } },
      },
    });

    return artworks.map((a) => ({
      artworkId: a.artworkId,
      title: a.title,
      slug: a.slug,
      artistId: a.artistId,
      artistName: (a as unknown as { artist?: { fullName: string } }).artist?.fullName ?? 'Artist',
      status: a.status as ArtworkStatus,
      pricingMode: a.pricingMode as PricingMode,
      listPrice: Number(a.basePrice.toString()),
      currency: a.currency,
      medium: a.medium,
      yearCreated: a.yearCreated,
      provenance: a.provenance,
      primaryCategoryName:
        (a as unknown as { primaryCategory?: { name: string } | null }).primaryCategory?.name ??
        null,
      createdAt: a.createdAt.toISOString(),
    }));
  }

  async moderateArtwork(
    artworkId: string,
    dto: ModerateArtworkDto,
  ): Promise<AdminArtworkQueueItem> {
    const existing = await this.prisma.artwork.findUnique({ where: { artworkId } });
    if (!existing) throw new NotFoundException('Artwork not found.');

    const updated = await this.prisma.artwork.update({
      where: { artworkId },
      data: { status: dto.status as unknown as PrismaArtworkStatus },
      include: {
        artist: { select: { fullName: true } },
        primaryCategory: { select: { name: true } },
      },
    });

    await this.searchService.syncArtworkById(artworkId);

    return {
      artworkId: updated.artworkId,
      title: updated.title,
      slug: updated.slug,
      artistId: updated.artistId,
      artistName:
        (updated as unknown as { artist?: { fullName: string } }).artist?.fullName ?? 'Artist',
      status: updated.status as ArtworkStatus,
      pricingMode: updated.pricingMode as PricingMode,
      listPrice: Number(updated.basePrice.toString()),
      currency: updated.currency,
      medium: updated.medium,
      yearCreated: updated.yearCreated,
      provenance: updated.provenance,
      primaryCategoryName:
        (updated as unknown as { primaryCategory?: { name: string } | null }).primaryCategory
          ?.name ?? null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  // ===========================================================================
  // Workspace 2: Scientific Category Taxonomy Editor
  // ===========================================================================

  async listAdminCategories(): Promise<AdminCategoryNode[]> {
    const categories = await this.prisma.category.findMany({
      orderBy: [{ taxonomyAxis: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });

    return categories.map((cat) => this.toAdminCategoryNode(cat));
  }

  async createCategory(dto: CreateCategoryDto): Promise<AdminCategoryNode> {
    const existingSlug = await this.prisma.category.findUnique({ where: { slug: dto.slug } });
    if (existingSlug) {
      throw new ConflictException(`Category slug "${dto.slug}" already exists.`);
    }

    if (dto.parentId) {
      const parent = await this.prisma.category.findUnique({
        where: { categoryId: dto.parentId },
      });
      if (!parent) throw new NotFoundException('Parent category not found.');
    }

    const created = await this.prisma.category.create({
      data: {
        name: dto.name.trim(),
        slug: dto.slug.trim().toLowerCase(),
        taxonomyAxis: dto.taxonomyAxis as unknown as PrismaTaxonomyAxis,
        parentId: dto.parentId ?? null,
        description: dto.description ?? null,
        sortOrder: dto.sortOrder ?? 0,
        commissionRatePercent:
          dto.commissionRatePercent !== undefined && dto.commissionRatePercent !== null
            ? dto.commissionRatePercent.toFixed(2)
            : null,
      },
    });

    return this.toAdminCategoryNode(created);
  }

  async updateCategory(categoryId: string, dto: UpdateCategoryDto): Promise<AdminCategoryNode> {
    const existing = await this.prisma.category.findUnique({ where: { categoryId } });
    if (!existing) throw new NotFoundException('Category not found.');

    if (dto.parentId === categoryId) {
      throw new BadRequestException('A category cannot be its own parent.');
    }

    const updated = await this.prisma.category.update({
      where: { categoryId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.slug !== undefined ? { slug: dto.slug.trim().toLowerCase() } : {}),
        ...(dto.taxonomyAxis !== undefined
          ? { taxonomyAxis: dto.taxonomyAxis as unknown as PrismaTaxonomyAxis }
          : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.commissionRatePercent !== undefined
          ? {
              commissionRatePercent:
                dto.commissionRatePercent === null ? null : dto.commissionRatePercent.toFixed(2),
            }
          : {}),
      },
    });

    return this.toAdminCategoryNode(updated);
  }

  async deleteCategory(categoryId: string): Promise<{ deleted: true; categoryId: string }> {
    const existing = await this.prisma.category.findUnique({ where: { categoryId } });
    if (!existing) throw new NotFoundException('Category not found.');

    const childCount = await this.prisma.category.count({ where: { parentId: categoryId } });
    if (childCount > 0) {
      throw new ConflictException('Cannot delete a category that still has child categories.');
    }

    const artworkCount = await this.prisma.artwork.count({
      where: { categoryId },
    });
    if (artworkCount > 0) {
      throw new ConflictException('Cannot delete a category assigned as primary to artworks.');
    }

    await this.prisma.category.delete({ where: { categoryId } });
    return { deleted: true, categoryId };
  }

  // ===========================================================================
  // Workspace 3: Commission Config, Running-Fund Ledger & CSV Export
  // ===========================================================================

  async getCommissionConfig(): Promise<AdminCommissionConfigResponse> {
    const [globalSetting, gatewaySetting, categories] = await Promise.all([
      this.prisma.platformSetting.findUnique({
        where: { key: 'default_platform_commission_percent' },
      }),
      this.prisma.platformSetting.findUnique({
        where: { key: 'estimated_gateway_fee_percent' },
      }),
      this.listAdminCategories(),
    ]);

    return {
      defaultCommissionPercent: globalSetting ? Number(globalSetting.value) : 15,
      estimatedGatewayFeePercent: gatewaySetting ? Number(gatewaySetting.value) : 3,
      categories,
    };
  }

  async updateGlobalCommission(
    adminId: string,
    dto: UpdateGlobalCommissionDto,
  ): Promise<AdminCommissionConfigResponse> {
    await this.prisma.platformSetting.upsert({
      where: { key: 'default_platform_commission_percent' },
      update: {
        value: dto.defaultCommissionPercent.toFixed(2),
        updatedBy: adminId,
      },
      create: {
        key: 'default_platform_commission_percent',
        value: dto.defaultCommissionPercent.toFixed(2),
        description: 'Global default platform running-fund commission percentage',
        updatedBy: adminId,
      },
    });

    if (dto.estimatedGatewayFeePercent !== undefined) {
      await this.prisma.platformSetting.upsert({
        where: { key: 'estimated_gateway_fee_percent' },
        update: {
          value: dto.estimatedGatewayFeePercent.toFixed(2),
          updatedBy: adminId,
        },
        create: {
          key: 'estimated_gateway_fee_percent',
          value: dto.estimatedGatewayFeePercent.toFixed(2),
          description: 'Estimated payment gateway fee percentage',
          updatedBy: adminId,
        },
      });
    }

    return this.getCommissionConfig();
  }

  async getPlatformLedger(): Promise<PaymentLedgerEntryResponse[]> {
    const rows = await this.prisma.payment.findMany({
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
    });

    return rows.map((row) => {
      const orderRel = (
        row as unknown as {
          order: {
            orderNumber: string;
            orderStatus: string;
            items?: Array<{ artwork: { title: string } }>;
          };
        }
      ).order;
      const artworkRel = (row as unknown as { artwork?: { title: string } | null }).artwork;
      const fallbackTitle = orderRel?.items?.[0]?.artwork.title ?? null;

      return {
        paymentId: row.paymentId,
        orderId: row.orderId,
        orderNumber: orderRel?.orderNumber ?? '',
        customerId: row.customerId,
        artworkId: row.artworkId,
        artworkTitle: artworkRel?.title ?? fallbackTitle,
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
        orderStatus: (orderRel?.orderStatus ?? OrderStatus.PAID) as OrderStatus,
        escrowReleasedAt: row.escrowReleasedAt ? row.escrowReleasedAt.toISOString() : null,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async exportLedgerCsv(): Promise<string> {
    const entries = await this.getPlatformLedger();
    const header = [
      'paymentId',
      'orderNumber',
      'artworkTitle',
      'provider',
      'grossAmount',
      'commissionRatePercent',
      'platformFee',
      'gatewayFee',
      'artistNet',
      'currency',
      'paymentStatus',
      'orderStatus',
      'paidAt',
      'escrowReleasedAt',
    ].join(',');

    const rows = entries.map((e) =>
      [
        escapeCsvCell(e.paymentId),
        escapeCsvCell(e.orderNumber),
        escapeCsvCell(e.artworkTitle),
        escapeCsvCell(e.provider),
        escapeCsvCell(e.grossAmount.toFixed(2)),
        escapeCsvCell(e.commissionRatePercent.toFixed(2)),
        escapeCsvCell(e.platformFee.toFixed(2)),
        escapeCsvCell(e.gatewayFee.toFixed(2)),
        escapeCsvCell(e.artistNet.toFixed(2)),
        escapeCsvCell(e.currency),
        escapeCsvCell(e.paymentStatus),
        escapeCsvCell(e.orderStatus),
        escapeCsvCell(e.paidAt),
        escapeCsvCell(e.escrowReleasedAt),
      ].join(','),
    );

    return [header, ...rows].join('\n');
  }

  // ===========================================================================
  // Workspace 4: Dispute Resolution & Manual Escrow Overrides
  // ===========================================================================

  async openDispute(
    actorId: string,
    actorRole: UserRole,
    dto: OpenDisputeDto,
  ): Promise<AdminDisputeResponse> {
    const order = await this.prisma.order.findUnique({
      where: { orderId: dto.orderId },
      include: { items: { select: { artistId: true } } },
    });
    if (!order) throw new NotFoundException('Order not found.');

    const isArtist = (order as unknown as { items: Array<{ artistId: string }> }).items.some(
      (i) => i.artistId === actorId,
    );
    if (actorRole !== UserRole.ADMIN && order.customerId !== actorId && !isArtist) {
      throw new ForbiddenException('You are not authorized to open a dispute on this order.');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const dispute = await tx.dispute.create({
        data: {
          orderId: dto.orderId,
          shipmentId: dto.shipmentId ?? null,
          openedByUserId: actorId,
          reason: dto.reason.trim(),
          description: dto.description.trim(),
          evidenceUrls: dto.evidenceUrls ?? [],
          status: PrismaDisputeStatus.OPEN,
        },
        include: {
          order: { select: { orderNumber: true } },
          openedBy: { select: { fullName: true } },
        },
      });

      await tx.order.update({
        where: { orderId: dto.orderId },
        data: { orderStatus: PrismaOrderStatus.DISPUTED },
      });

      if (dto.shipmentId) {
        await tx.shipment.update({
          where: { shipmentId: dto.shipmentId },
          data: { shippingStatus: PrismaShippingStatus.DISPUTED },
        });
      }

      return dispute;
    });

    return this.toDisputeResponse(created);
  }

  async listDisputes(): Promise<AdminDisputeResponse[]> {
    const disputes = await this.prisma.dispute.findMany({
      orderBy: [{ createdAt: 'desc' }],
      include: {
        order: { select: { orderNumber: true } },
        openedBy: { select: { fullName: true } },
      },
    });

    return disputes.map((d) => this.toDisputeResponse(d));
  }

  async resolveDispute(
    disputeId: string,
    adminId: string,
    dto: ResolveDisputeDto,
  ): Promise<AdminDisputeResponse> {
    const existing = await this.prisma.dispute.findUnique({ where: { disputeId } });
    if (!existing) throw new NotFoundException('Dispute not found.');

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const dispute = await tx.dispute.update({
        where: { disputeId },
        data: {
          status: dto.status as unknown as PrismaDisputeStatus,
          resolutionNotes: dto.resolutionNotes.trim(),
          resolvedByUserId: adminId,
          resolvedAt: now,
        },
        include: {
          order: { select: { orderNumber: true } },
          openedBy: { select: { fullName: true } },
        },
      });

      if (dto.escrowAction === 'RELEASE_ESCROW') {
        await tx.payment.updateMany({
          where: { orderId: existing.orderId },
          data: {
            paymentStatus: PrismaPaymentStatus.RELEASED,
            escrowReleasedAt: now,
          },
        });
        await tx.order.update({
          where: { orderId: existing.orderId },
          data: { orderStatus: PrismaOrderStatus.DELIVERED },
        });
      } else if (dto.escrowAction === 'REFUND_BUYER') {
        await tx.payment.updateMany({
          where: { orderId: existing.orderId },
          data: { paymentStatus: PrismaPaymentStatus.REFUNDED },
        });
        await tx.order.update({
          where: { orderId: existing.orderId },
          data: { orderStatus: PrismaOrderStatus.CANCELLED },
        });
      }

      return dispute;
    });

    return this.toDisputeResponse(updated);
  }

  async overrideEscrow(
    paymentId: string,
    dto: EscrowOverrideDto,
  ): Promise<{ paymentId: string; paymentStatus: PaymentStatus; reason: string }> {
    const payment = await this.prisma.payment.findUnique({ where: { paymentId } });
    if (!payment) throw new NotFoundException('Payment record not found.');

    const now = new Date();
    const nextStatus =
      dto.action === 'RELEASE_ESCROW' ? PrismaPaymentStatus.RELEASED : PrismaPaymentStatus.REFUNDED;

    const updated = await this.prisma.payment.update({
      where: { paymentId },
      data: {
        paymentStatus: nextStatus,
        ...(dto.action === 'RELEASE_ESCROW' ? { escrowReleasedAt: now } : {}),
      },
    });

    return {
      paymentId: updated.paymentId,
      paymentStatus: updated.paymentStatus as PaymentStatus,
      reason: dto.reason,
    };
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private toAdminCategoryNode(cat: {
    categoryId: string;
    parentId: string | null;
    name: string;
    slug: string;
    taxonomyAxis: string;
    description: string | null;
    sortOrder: number;
    commissionRatePercent: { toString(): string } | null;
  }): AdminCategoryNode {
    return {
      categoryId: cat.categoryId,
      parentId: cat.parentId,
      name: cat.name,
      slug: cat.slug,
      taxonomyAxis: cat.taxonomyAxis as TaxonomyAxis,
      description: cat.description,
      sortOrder: cat.sortOrder,
      commissionRatePercent: cat.commissionRatePercent
        ? Number(cat.commissionRatePercent.toString())
        : null,
    };
  }

  private toDisputeResponse(row: {
    disputeId: string;
    orderId: string;
    shipmentId: string | null;
    openedByUserId: string;
    reason: string;
    description: string;
    evidenceUrls: string[];
    status: string;
    resolutionNotes: string | null;
    resolvedByUserId: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
    order?: { orderNumber: string };
    openedBy?: { fullName: string };
  }): AdminDisputeResponse {
    return {
      disputeId: row.disputeId,
      orderId: row.orderId,
      orderNumber: row.order?.orderNumber ?? '',
      shipmentId: row.shipmentId,
      openedByUserId: row.openedByUserId,
      openedByName: row.openedBy?.fullName ?? 'User',
      reason: row.reason,
      description: row.description,
      evidenceUrls: row.evidenceUrls ?? [],
      status: row.status as DisputeStatus,
      resolutionNotes: row.resolutionNotes,
      resolvedByUserId: row.resolvedByUserId,
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
