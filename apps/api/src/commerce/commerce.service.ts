import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  ArtworkStatus as PrismaArtworkStatus,
  OrderStatus as PrismaOrderStatus,
} from '@prisma/client';
import type {
  AddressDto,
  ArtworkResponse,
  CartItemResponse,
  CartSummaryResponse,
  OrderResponse,
  ShippingEstimateBreakdown,
} from '@art-gallery/shared';
import {
  ArtworkOrientation,
  ArtworkStatus,
  OrderStatus,
  PricingMode,
  TaxonomyAxis,
  UserRole,
} from '@art-gallery/shared';
import { MediaStorageService } from '../media/media-storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisLockService } from '../redis/redis-lock.service';
import { SearchService } from '../search/search.service';
import {
  AddToCartDto,
  CheckoutOrderDto,
  CreateAddressDto,
  EstimateCartDto,
  UpdateCartItemDto,
} from './dto/commerce.dto';
import {
  computeCommissionSplit,
  computeFramingCratingFee,
  estimateFineArtShipping,
} from './pricing-math.util';

const DEFAULT_RESERVATION_TTL_SECONDS = 900; // 15 minutes

interface HydratedCartRow {
  cartItemId: string;
  customerId: string;
  artworkId: string;
  includeFraming: boolean;
  includeCrating: boolean;
  createdAt: Date;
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
    primaryCategory?: { commissionRatePercent: { toString(): string } | null } | null;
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

interface HydratedOrderRow {
  orderId: string;
  orderNumber: string;
  customerId: string;
  artworkId: string | null;
  subtotalAmount: { toString(): string };
  framingCratingFee: { toString(): string };
  shippingAmount: { toString(): string };
  totalAmount: { toString(): string };
  currency: string;
  orderStatus: string;
  reservationExpiresAt: Date | null;
  shippingAddressSnapshot: Record<string, unknown> | null;
  createdAt: Date;
  items: Array<{
    orderItemId: string;
    artworkId: string;
    artistId: string;
    unitPrice: { toString(): string };
    framingCratingFee: { toString(): string };
    commissionRatePercent: { toString(): string };
    platformFee: { toString(): string };
    artistNet: { toString(): string };
    artwork: { title: string; slug: string };
    artist: { fullName: string };
  }>;
}

@Injectable()
export class CommerceService implements OnModuleDestroy {
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisLockService) private readonly redisLock: RedisLockService,
    @Inject(MediaStorageService) private readonly mediaStorage: MediaStorageService,
    @Inject(SearchService) private readonly searchService: SearchService,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.expiryTimers.values()) {
      clearTimeout(timer);
    }
    this.expiryTimers.clear();
  }

  // --------------------------------------------------------------------------
  // Shipping Addresses
  // --------------------------------------------------------------------------

  async listAddresses(userId: string): Promise<AddressDto[]> {
    const rows = await this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((a) => ({
      addressId: a.addressId,
      userId: a.userId,
      label: a.label,
      recipientName: a.recipientName,
      line1: a.line1,
      line2: a.line2,
      city: a.city,
      state: a.state,
      postalCode: a.postalCode,
      countryCode: a.countryCode,
      phone: a.phone,
      isDefault: a.isDefault,
    }));
  }

  async createAddress(userId: string, dto: CreateAddressDto): Promise<AddressDto> {
    const existingCount = await this.prisma.address.count({ where: { userId } });
    const shouldBeDefault = dto.isDefault ?? existingCount === 0;

    const created = await this.prisma.$transaction(async (tx) => {
      if (shouldBeDefault) {
        await tx.address.updateMany({
          where: { userId },
          data: { isDefault: false },
        });
      }

      return tx.address.create({
        data: {
          userId,
          label: dto.label?.trim() || 'Primary',
          recipientName: dto.recipientName.trim(),
          line1: dto.line1.trim(),
          line2: dto.line2?.trim() || null,
          city: dto.city.trim(),
          state: dto.state.trim(),
          postalCode: dto.postalCode.trim(),
          countryCode: dto.countryCode.trim().toUpperCase(),
          phone: dto.phone?.trim() || null,
          isDefault: shouldBeDefault,
        },
      });
    });

    return {
      addressId: created.addressId,
      userId: created.userId,
      label: created.label,
      recipientName: created.recipientName,
      line1: created.line1,
      line2: created.line2,
      city: created.city,
      state: created.state,
      postalCode: created.postalCode,
      countryCode: created.countryCode,
      phone: created.phone,
      isDefault: created.isDefault,
    };
  }

  async deleteAddress(userId: string, addressId: string): Promise<{ deleted: boolean }> {
    const existing = await this.prisma.address.findUnique({
      where: { addressId },
      select: { userId: true },
    });
    if (!existing) throw new NotFoundException('Address not found.');
    if (existing.userId !== userId) throw new ForbiddenException('Access denied.');

    await this.prisma.address.delete({ where: { addressId } });
    return { deleted: true };
  }

  // --------------------------------------------------------------------------
  // Persistent Multi-Artist Shopping Cart
  // --------------------------------------------------------------------------

  async getCartSummary(customerId: string, addressId?: string): Promise<CartSummaryResponse> {
    await this.releaseExpiredReservations();

    const [cartRows, addresses] = await Promise.all([
      this.prisma.cartItem.findMany({
        where: { customerId },
        orderBy: { createdAt: 'asc' },
        include: {
          artwork: {
            include: {
              artist: { select: { fullName: true } },
              primaryCategory: { select: { commissionRatePercent: true } },
              artworkCategories: { include: { category: true } },
            },
          },
        },
      }) as unknown as Promise<HydratedCartRow[]>,
      this.listAddresses(customerId),
    ]);

    const selectedAddress =
      (addressId ? addresses.find((a) => a.addressId === addressId) : undefined) ??
      addresses.find((a) => a.isDefault) ??
      addresses[0];

    const items: CartItemResponse[] = cartRows.map((row) => {
      const widthCm = Number(row.artwork.widthCm.toString());
      const heightCm = Number(row.artwork.heightCm.toString());
      const fee = computeFramingCratingFee(
        widthCm,
        heightCm,
        row.includeFraming,
        row.includeCrating,
      );
      return {
        cartItemId: row.cartItemId,
        artworkId: row.artworkId,
        includeFraming: row.includeFraming,
        includeCrating: row.includeCrating,
        framingCratingFee: fee,
        artwork: this.toArtworkResponse(row.artwork),
      };
    });

    const subtotalAmount = Number(
      items.reduce((sum, item) => sum + item.artwork.basePrice, 0).toFixed(2),
    );
    const framingCratingFee = Number(
      items.reduce((sum, item) => sum + item.framingCratingFee, 0).toFixed(2),
    );
    const shippingEstimate = estimateFineArtShipping(
      items.map((item) => ({
        artistId: item.artwork.artistId,
        unitPrice: item.artwork.basePrice,
        widthCm: item.artwork.widthCm,
        heightCm: item.artwork.heightCm,
      })),
      selectedAddress?.countryCode ?? 'US',
    );
    const totalAmount = Number(
      (subtotalAmount + framingCratingFee + shippingEstimate.totalShippingAmount).toFixed(2),
    );

    return {
      items,
      artistCount: new Set(items.map((item) => item.artwork.artistId)).size,
      subtotalAmount,
      framingCratingFee,
      shippingEstimate,
      totalAmount,
      currency: 'USD',
      selectedAddressId: selectedAddress?.addressId ?? null,
      addresses,
    };
  }

  async addToCart(customerId: string, dto: AddToCartDto): Promise<CartSummaryResponse> {
    await this.releaseExpiredReservations();

    const artwork = await this.prisma.artwork.findUnique({
      where: { artworkId: dto.artworkId },
      select: { artworkId: true, pricingMode: true, status: true },
    });

    if (!artwork) {
      throw new NotFoundException('Artwork not found.');
    }
    if (artwork.pricingMode !== PricingMode.FIXED) {
      throw new BadRequestException(
        'Variable-price works must be purchased through auctions or accepted offers.',
      );
    }
    if (artwork.status !== ArtworkStatus.AVAILABLE) {
      throw new ConflictException(`Artwork is currently ${artwork.status} and cannot be added.`);
    }

    await this.prisma.cartItem.upsert({
      where: {
        customerId_artworkId: {
          customerId,
          artworkId: dto.artworkId,
        },
      },
      update: {
        includeFraming: dto.includeFraming ?? undefined,
        includeCrating: dto.includeCrating ?? undefined,
      },
      create: {
        customerId,
        artworkId: dto.artworkId,
        includeFraming: dto.includeFraming ?? false,
        includeCrating: dto.includeCrating ?? false,
      },
    });

    return this.getCartSummary(customerId);
  }

  async updateCartItem(
    customerId: string,
    artworkId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartSummaryResponse> {
    await this.prisma.cartItem.updateMany({
      where: { customerId, artworkId },
      data: {
        includeFraming: dto.includeFraming,
        includeCrating: dto.includeCrating,
      },
    });
    return this.getCartSummary(customerId);
  }

  async removeCartItem(customerId: string, artworkId: string): Promise<CartSummaryResponse> {
    await this.prisma.cartItem.deleteMany({
      where: { customerId, artworkId },
    });
    return this.getCartSummary(customerId);
  }

  async estimateShippingForCart(
    customerId: string,
    dto: EstimateCartDto,
  ): Promise<ShippingEstimateBreakdown> {
    const summary = await this.getCartSummary(customerId, dto.addressId);
    let countryCode = dto.countryCode;

    if (!countryCode && dto.addressId) {
      const addr = summary.addresses.find((a) => a.addressId === dto.addressId);
      countryCode = addr?.countryCode;
    }

    return estimateFineArtShipping(
      summary.items.map((item) => ({
        artistId: item.artwork.artistId,
        unitPrice: item.artwork.basePrice,
        widthCm: item.artwork.widthCm,
        heightCm: item.artwork.heightCm,
      })),
      countryCode ?? 'US',
    );
  }

  // --------------------------------------------------------------------------
  // Fixed-Price Checkout & 15-Minute Redis/PostgreSQL Atomic Inventory Lock
  // --------------------------------------------------------------------------

  async checkoutCart(customerId: string, dto: CheckoutOrderDto): Promise<OrderResponse> {
    await this.releaseExpiredReservations();

    const addresses = await this.listAddresses(customerId);
    const chosenAddress =
      (dto.shippingAddressId
        ? addresses.find((a) => a.addressId === dto.shippingAddressId)
        : undefined) ??
      addresses.find((a) => a.isDefault) ??
      addresses[0];

    if (!chosenAddress) {
      throw new BadRequestException('Please select or create a shipping address before checkout.');
    }

    const cartRows = (await this.prisma.cartItem.findMany({
      where: {
        customerId,
        artworkId: dto.artworkIds && dto.artworkIds.length > 0 ? { in: dto.artworkIds } : undefined,
      },
      include: {
        artwork: {
          include: {
            artist: { select: { fullName: true } },
            primaryCategory: { select: { commissionRatePercent: true } },
            artworkCategories: { include: { category: true } },
          },
        },
      },
    })) as unknown as HydratedCartRow[];

    if (cartRows.length === 0) {
      throw new BadRequestException('Your shopping cart is empty.');
    }

    // Sort deterministically to prevent multi-artwork lock deadlocks
    const sortedRows = [...cartRows].sort((a, b) => a.artworkId.localeCompare(b.artworkId));
    const ttlSeconds = await this.resolveLockTtlSeconds();
    const acquiredLocks: Array<{ key: string; token: string }> = [];

    try {
      for (const row of sortedRows) {
        if (row.artwork.pricingMode !== PricingMode.FIXED) {
          throw new BadRequestException(
            `Artwork "${row.artwork.title}" is not a fixed-price listing.`,
          );
        }

        const lockKey = `lock:artwork:${row.artworkId}`;
        const token = await this.redisLock.acquireLock(lockKey, ttlSeconds);
        if (!token) {
          throw new ConflictException(
            `Artwork "${row.artwork.title}" is currently reserved by another collector.`,
          );
        }
        acquiredLocks.push({ key: lockKey, token });
      }

      const defaultCommissionPercent = await this.resolveDefaultCommissionPercent();
      const shippingEstimate = estimateFineArtShipping(
        sortedRows.map((row) => ({
          artistId: row.artwork.artistId,
          unitPrice: Number(row.artwork.basePrice.toString()),
          widthCm: Number(row.artwork.widthCm.toString()),
          heightCm: Number(row.artwork.heightCm.toString()),
        })),
        chosenAddress.countryCode,
      );

      let subtotalAmount = 0;
      let framingCratingFee = 0;

      const preparedItems = sortedRows.map((row) => {
        const unitPrice = Number(row.artwork.basePrice.toString());
        const widthCm = Number(row.artwork.widthCm.toString());
        const heightCm = Number(row.artwork.heightCm.toString());
        const addOnFee = computeFramingCratingFee(
          widthCm,
          heightCm,
          row.includeFraming,
          row.includeCrating,
        );
        subtotalAmount += unitPrice;
        framingCratingFee += addOnFee;

        const categoryOverride = row.artwork.primaryCategory?.commissionRatePercent
          ? Number(row.artwork.primaryCategory.commissionRatePercent.toString())
          : null;
        const ratePercent = categoryOverride ?? defaultCommissionPercent;
        const split = computeCommissionSplit(unitPrice, ratePercent);

        return {
          artworkId: row.artworkId,
          artistId: row.artwork.artistId,
          unitPrice,
          framingCratingFee: addOnFee,
          commissionRatePercent: split.commissionRatePercent,
          platformFee: split.platformFee,
          artistNet: split.artistNet,
        };
      });

      subtotalAmount = Number(subtotalAmount.toFixed(2));
      framingCratingFee = Number(framingCratingFee.toFixed(2));
      const totalAmount = Number(
        (subtotalAmount + framingCratingFee + shippingEstimate.totalShippingAmount).toFixed(2),
      );

      const reservationExpiresAt = new Date(Date.now() + ttlSeconds * 1000);
      const orderNumber = `ORD-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;

      const createdOrder = (await this.prisma.$transaction(async (tx) => {
        for (const item of preparedItems) {
          const updated = await tx.artwork.updateMany({
            where: {
              artworkId: item.artworkId,
              status: PrismaArtworkStatus.AVAILABLE,
              pricingMode: PricingMode.FIXED,
            },
            data: {
              status: PrismaArtworkStatus.RESERVED,
            },
          });

          if (updated.count !== 1) {
            throw new ConflictException(
              'One or more artworks in your cart are no longer available.',
            );
          }
        }

        const order = await tx.order.create({
          data: {
            orderNumber,
            customerId,
            artworkId: preparedItems.length === 1 ? preparedItems[0]!.artworkId : null,
            shippingAddressId: chosenAddress.addressId,
            shippingAddressSnapshot: chosenAddress as unknown as object,
            subtotalAmount: subtotalAmount.toFixed(2),
            framingCratingFee: framingCratingFee.toFixed(2),
            shippingAmount: shippingEstimate.totalShippingAmount.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            currency: 'USD',
            orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
            reservationExpiresAt,
            items: {
              create: preparedItems.map((item) => ({
                artworkId: item.artworkId,
                artistId: item.artistId,
                unitPrice: item.unitPrice.toFixed(2),
                framingCratingFee: item.framingCratingFee.toFixed(2),
                commissionRatePercent: item.commissionRatePercent.toFixed(2),
                platformFee: item.platformFee.toFixed(2),
                artistNet: item.artistNet.toFixed(2),
              })),
            },
          },
          include: {
            items: {
              include: {
                artwork: { select: { title: true, slug: true } },
                artist: { select: { fullName: true } },
              },
            },
          },
        });

        await tx.cartItem.deleteMany({
          where: {
            customerId,
            artworkId: { in: preparedItems.map((i) => i.artworkId) },
          },
        });

        return order;
      })) as unknown as HydratedOrderRow;

      for (const item of preparedItems) {
        await this.searchService.syncArtworkById(item.artworkId);
      }

      this.scheduleReservationExpiry(createdOrder.orderId, ttlSeconds * 1000);

      return this.toOrderResponse(createdOrder);
    } catch (error) {
      await Promise.all(
        acquiredLocks.map((lock) => this.redisLock.releaseLock(lock.key, lock.token)),
      );
      throw error;
    }
  }

  async listCustomerOrders(customerId: string): Promise<OrderResponse[]> {
    await this.releaseExpiredReservations();

    const orders = (await this.prisma.order.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            artwork: { select: { title: true, slug: true } },
            artist: { select: { fullName: true } },
          },
        },
      },
    })) as unknown as HydratedOrderRow[];

    return orders.map((order) => this.toOrderResponse(order));
  }

  async getOrderById(
    orderId: string,
    actorId: string,
    actorRole: UserRole,
  ): Promise<OrderResponse> {
    await this.releaseExpiredReservations();

    const order = (await this.prisma.order.findUnique({
      where: { orderId },
      include: {
        items: {
          include: {
            artwork: { select: { title: true, slug: true } },
            artist: { select: { fullName: true } },
          },
        },
      },
    })) as unknown as HydratedOrderRow | null;

    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== actorId && actorRole !== UserRole.ADMIN) {
      throw new ForbiddenException('You are not authorized to view this order.');
    }

    return this.toOrderResponse(order);
  }

  async cancelPendingOrder(orderId: string, customerId: string): Promise<OrderResponse> {
    const order = (await this.prisma.order.findUnique({
      where: { orderId },
      include: {
        items: {
          include: {
            artwork: { select: { title: true, slug: true } },
            artist: { select: { fullName: true } },
          },
        },
      },
    })) as unknown as HydratedOrderRow | null;

    if (!order) throw new NotFoundException('Order not found.');
    if (order.customerId !== customerId) {
      throw new ForbiddenException('You cannot cancel another collector order.');
    }
    if (order.orderStatus !== OrderStatus.PENDING_PAYMENT) {
      throw new BadRequestException(`Cannot cancel order in status ${order.orderStatus}.`);
    }

    const updated = await this.expireOrCancelOrder(order);
    return updated;
  }

  async releaseExpiredReservations(): Promise<number> {
    const now = new Date();
    const expiredOrders = (await this.prisma.order.findMany({
      where: {
        orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
        reservationExpiresAt: { lte: now },
      },
      include: {
        items: {
          include: {
            artwork: { select: { title: true, slug: true } },
            artist: { select: { fullName: true } },
          },
        },
      },
    })) as unknown as HydratedOrderRow[];

    for (const order of expiredOrders) {
      await this.expireOrCancelOrder(order);
    }

    return expiredOrders.length;
  }

  private async expireOrCancelOrder(order: HydratedOrderRow): Promise<OrderResponse> {
    const existingTimer = this.expiryTimers.get(order.orderId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.expiryTimers.delete(order.orderId);
    }

    const updated = (await this.prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: {
          orderId: order.orderId,
          orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
        },
        data: {
          orderStatus: PrismaOrderStatus.CANCELLED,
        },
      });

      if (changed.count === 1) {
        for (const item of order.items) {
          await tx.artwork.updateMany({
            where: {
              artworkId: item.artworkId,
              status: PrismaArtworkStatus.RESERVED,
            },
            data: {
              status: PrismaArtworkStatus.AVAILABLE,
            },
          });
        }
      }

      return tx.order.findUnique({
        where: { orderId: order.orderId },
        include: {
          items: {
            include: {
              artwork: { select: { title: true, slug: true } },
              artist: { select: { fullName: true } },
            },
          },
        },
      });
    })) as unknown as HydratedOrderRow;

    for (const item of order.items) {
      await this.redisLock.forceReleaseLock(`lock:artwork:${item.artworkId}`);
      await this.searchService.syncArtworkById(item.artworkId);
    }

    return this.toOrderResponse(updated);
  }

  private scheduleReservationExpiry(orderId: string, delayMs: number): void {
    const safeDelay = Math.max(100, Math.min(delayMs, 2_147_483_647));
    const timer = setTimeout(() => {
      this.expiryTimers.delete(orderId);
      void this.releaseExpiredReservations().catch(() => undefined);
    }, safeDelay);
    timer.unref();
    this.expiryTimers.set(orderId, timer);
  }

  private async resolveLockTtlSeconds(): Promise<number> {
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: 'checkout_lock_ttl_seconds' },
      });
      if (setting) {
        const parsed = Number(setting.value);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    } catch {
      // Fallback to default 15-minute lock
    }
    const envVal = Number(process.env.CHECKOUT_LOCK_TTL_SECONDS);
    if (Number.isFinite(envVal) && envVal > 0) return envVal;
    return DEFAULT_RESERVATION_TTL_SECONDS;
  }

  private async resolveDefaultCommissionPercent(): Promise<number> {
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: 'default_platform_commission_percent' },
      });
      if (setting) {
        const parsed = Number(setting.value);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
    } catch {
      // Fallback to 15%
    }
    const envVal = Number(process.env.DEFAULT_PLATFORM_COMMISSION_PERCENT);
    return Number.isFinite(envVal) && envVal >= 0 ? envVal : 15;
  }

  private toArtworkResponse(art: HydratedCartRow['artwork']): ArtworkResponse {
    const ttlSeconds = 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const thumbWebpKey = art.thumbnailKey
      ? art.thumbnailKey.replace(/thumb\.avif$/, 'thumb.webp')
      : null;

    return {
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
  }

  toOrderResponse(order: HydratedOrderRow): OrderResponse {
    return {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      customerId: order.customerId,
      artworkId: order.artworkId,
      subtotalAmount: Number(order.subtotalAmount.toString()),
      framingCratingFee: Number(order.framingCratingFee.toString()),
      shippingAmount: Number(order.shippingAmount.toString()),
      totalAmount: Number(order.totalAmount.toString()),
      currency: order.currency,
      orderStatus: order.orderStatus as OrderStatus,
      reservationExpiresAt: order.reservationExpiresAt
        ? order.reservationExpiresAt.toISOString()
        : null,
      shippingAddressSnapshot: order.shippingAddressSnapshot,
      items: order.items.map((item) => ({
        orderItemId: item.orderItemId,
        artworkId: item.artworkId,
        artworkTitle: item.artwork.title,
        artworkSlug: item.artwork.slug,
        artistId: item.artistId,
        artistName: item.artist.fullName,
        unitPrice: Number(item.unitPrice.toString()),
        framingCratingFee: Number(item.framingCratingFee.toString()),
        commissionRatePercent: Number(item.commissionRatePercent.toString()),
        platformFee: Number(item.platformFee.toString()),
        artistNet: Number(item.artistNet.toString()),
      })),
      createdAt: order.createdAt.toISOString(),
    };
  }
}
