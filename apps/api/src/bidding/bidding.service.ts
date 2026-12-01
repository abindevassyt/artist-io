import { randomBytes } from 'node:crypto';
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
  BidOfferStatus as PrismaBidOfferStatus,
  BidOfferType as PrismaBidOfferType,
  OrderStatus as PrismaOrderStatus,
} from '@prisma/client';
import type {
  ArtistOfferInboxItem,
  AuctionStateResponse,
  AuthenticatedUser,
  BidOfferEventResponse,
  OrderResponse,
} from '@art-gallery/shared';
import {
  ArtworkStatus,
  BidOfferStatus,
  BidOfferType,
  PricingMode,
  UserRole,
} from '@art-gallery/shared';
import { CommerceService } from '../commerce/commerce.service';
import { computeCommissionSplit, estimateFineArtShipping } from '../commerce/pricing-math.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisLockService } from '../redis/redis-lock.service';
import { SearchService } from '../search/search.service';
import { BiddingBroadcasterService } from './bidding-broadcaster.service';
import { OfferResponseAction, RespondOfferDto, SubmitOfferDto } from './dto/bidding.dto';

const DEFAULT_MIN_INCREMENT = 50;
const DEFAULT_ANTI_SNIPING_SECONDS = 120; // 2-minute anti-sniping extension
const DEFAULT_CHECKOUT_LOCK_SECONDS = 900; // 15 minutes

interface HydratedBidOfferRow {
  bidId: string;
  artworkId: string;
  customerId: string;
  amount: { toString(): string };
  type: string;
  bidStatus: string;
  parentOfferId: string | null;
  message: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  customer: { fullName: string };
}

@Injectable()
export class BiddingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisLockService) private readonly redisLock: RedisLockService,
    @Inject(SearchService) private readonly searchService: SearchService,
    @Inject(CommerceService) private readonly commerceService: CommerceService,
    @Inject(BiddingBroadcasterService)
    private readonly broadcaster: BiddingBroadcasterService,
  ) {}

  async getAuctionState(
    artworkId: string,
    viewer?: AuthenticatedUser,
  ): Promise<AuctionStateResponse> {
    const artwork = await this.prisma.artwork.findUnique({
      where: { artworkId },
      include: {
        bidsOffers: {
          orderBy: { createdAt: 'desc' },
          include: { customer: { select: { fullName: true } } },
        },
      },
    });

    if (!artwork) {
      throw new NotFoundException('Artwork not found.');
    }

    const basePrice = Number(artwork.basePrice.toString());
    const minBidIncrement = artwork.minBidIncrement
      ? Number(artwork.minBidIncrement.toString())
      : DEFAULT_MIN_INCREMENT;
    const reservePrice = artwork.reservePrice ? Number(artwork.reservePrice.toString()) : null;

    const allEvents = artwork.bidsOffers as unknown as HydratedBidOfferRow[];
    const bids = allEvents
      .filter((e) => e.type === BidOfferType.AUCTION)
      .map((e) => this.toBidOfferResponse(e));

    const activeOrWonBids = bids.filter(
      (b) => b.bidStatus === BidOfferStatus.ACTIVE || b.bidStatus === BidOfferStatus.WON,
    );
    const currentHighestBid =
      activeOrWonBids.length > 0 ? Math.max(...activeOrWonBids.map((b) => b.amount)) : null;

    const minimumNextBid =
      currentHighestBid !== null
        ? Number((currentHighestBid + minBidIncrement).toFixed(2))
        : basePrice;

    const reserveMet =
      reservePrice === null || (currentHighestBid !== null && currentHighestBid >= reservePrice);

    const isArtistOrAdmin =
      viewer && (viewer.userId === artwork.artistId || viewer.role === UserRole.ADMIN);

    const offers = allEvents
      .filter((e) => e.type === BidOfferType.OFFER)
      .filter((e) => isArtistOrAdmin || (viewer && e.customerId === viewer.userId))
      .map((e) => this.toBidOfferResponse(e));

    return {
      artworkId: artwork.artworkId,
      artworkTitle: artwork.title,
      status: artwork.status as ArtworkStatus,
      pricingMode: artwork.pricingMode as PricingMode,
      basePrice,
      minBidIncrement,
      currentHighestBid,
      minimumNextBid,
      reserveMet,
      bidCount: bids.length,
      auctionStartAt: artwork.auctionStartAt ? artwork.auctionStartAt.toISOString() : null,
      auctionEndAt: artwork.auctionEndAt ? artwork.auctionEndAt.toISOString() : null,
      currency: artwork.currency,
      bids,
      offers,
    };
  }

  async placeAuctionBid(
    artworkId: string,
    customerId: string,
    amount: number,
  ): Promise<{
    bid: BidOfferEventResponse;
    currentHighestBid: number;
    minimumNextBid: number;
    reserveMet: boolean;
    auctionEndAt: string | null;
    extendedByAntiSniping: boolean;
  }> {
    const lockKey = `lock:auction:${artworkId}`;
    const lockToken = await this.redisLock.acquireLock(lockKey, 10);
    if (!lockToken) {
      throw new ConflictException('Another bid is currently being processed; please retry.');
    }

    try {
      const antiSnipingSeconds = await this.resolveAntiSnipingSeconds();
      const now = new Date();

      const outcome = await this.prisma.$transaction(async (tx) => {
        const artwork = await tx.artwork.findUnique({
          where: { artworkId },
          include: {
            bidsOffers: {
              where: {
                type: PrismaBidOfferType.AUCTION,
                bidStatus: PrismaBidOfferStatus.ACTIVE,
              },
              orderBy: { amount: 'desc' },
            },
          },
        });

        if (!artwork) {
          throw new NotFoundException('Artwork not found.');
        }
        if (artwork.pricingMode !== PricingMode.VARIABLE) {
          throw new BadRequestException('Bids can only be placed on VARIABLE-priced artworks.');
        }
        if (
          artwork.status !== ArtworkStatus.IN_AUCTION &&
          artwork.status !== ArtworkStatus.AVAILABLE
        ) {
          throw new ConflictException(
            `Artwork is currently ${artwork.status} and closed to bidding.`,
          );
        }
        if (artwork.artistId === customerId) {
          throw new ForbiddenException('Artists cannot bid on their own artwork.');
        }
        if (artwork.auctionStartAt && artwork.auctionStartAt > now) {
          throw new BadRequestException('Auction has not started yet.');
        }
        if (artwork.auctionEndAt && artwork.auctionEndAt <= now) {
          throw new BadRequestException('This auction has already ended.');
        }

        const basePrice = Number(artwork.basePrice.toString());
        const increment = artwork.minBidIncrement
          ? Number(artwork.minBidIncrement.toString())
          : DEFAULT_MIN_INCREMENT;
        const currentHigh = artwork.bidsOffers[0]
          ? Number(artwork.bidsOffers[0].amount.toString())
          : null;
        const minimumNextBid =
          currentHigh !== null ? Number((currentHigh + increment).toFixed(2)) : basePrice;

        if (amount < minimumNextBid) {
          throw new BadRequestException(
            `Bid of $${amount.toFixed(2)} is below the minimum required bid of $${minimumNextBid.toFixed(2)}.`,
          );
        }

        if (artwork.bidsOffers[0] && artwork.bidsOffers[0].customerId === customerId) {
          throw new BadRequestException('You are already the highest bidder.');
        }

        if (artwork.bidsOffers.length > 0) {
          await tx.bidOffer.updateMany({
            where: {
              artworkId,
              type: PrismaBidOfferType.AUCTION,
              bidStatus: PrismaBidOfferStatus.ACTIVE,
            },
            data: { bidStatus: PrismaBidOfferStatus.OUTBID },
          });
        }

        const createdBid = (await tx.bidOffer.create({
          data: {
            artworkId,
            customerId,
            amount: amount.toFixed(2),
            type: PrismaBidOfferType.AUCTION,
            bidStatus: PrismaBidOfferStatus.ACTIVE,
          },
          include: {
            customer: { select: { fullName: true } },
          },
        })) as unknown as HydratedBidOfferRow;

        let nextAuctionEndAt = artwork.auctionEndAt;
        let extendedByAntiSniping = false;

        if (
          artwork.auctionEndAt &&
          artwork.auctionEndAt.getTime() - now.getTime() <= antiSnipingSeconds * 1000
        ) {
          nextAuctionEndAt = new Date(now.getTime() + antiSnipingSeconds * 1000);
          extendedByAntiSniping = true;
        }

        if (artwork.status !== ArtworkStatus.IN_AUCTION || extendedByAntiSniping) {
          await tx.artwork.update({
            where: { artworkId },
            data: {
              status: PrismaArtworkStatus.IN_AUCTION,
              auctionEndAt: nextAuctionEndAt,
            },
          });
        }

        const reservePrice = artwork.reservePrice ? Number(artwork.reservePrice.toString()) : null;
        const reserveMet = reservePrice === null || amount >= reservePrice;

        return {
          bid: this.toBidOfferResponse(createdBid),
          currentHighestBid: amount,
          minimumNextBid: Number((amount + increment).toFixed(2)),
          reserveMet,
          auctionEndAt: nextAuctionEndAt ? nextAuctionEndAt.toISOString() : null,
          extendedByAntiSniping,
        };
      });

      this.broadcaster.emitBidPlaced({
        artworkId,
        ...outcome,
      });

      return outcome;
    } finally {
      await this.redisLock.releaseLock(lockKey, lockToken);
    }
  }

  async finalizeAuction(
    artworkId: string,
    actor?: AuthenticatedUser,
  ): Promise<{
    won: boolean;
    order: OrderResponse | null;
    winningBidId: string | null;
  }> {
    const lockKey = `lock:auction:${artworkId}`;
    const lockToken = await this.redisLock.acquireLock(lockKey, 15);
    if (!lockToken) {
      throw new ConflictException('Auction finalization already in progress.');
    }

    try {
      const artwork = await this.prisma.artwork.findUnique({
        where: { artworkId },
        include: {
          primaryCategory: { select: { commissionRatePercent: true } },
          bidsOffers: {
            where: {
              type: PrismaBidOfferType.AUCTION,
              bidStatus: PrismaBidOfferStatus.ACTIVE,
            },
            orderBy: { amount: 'desc' },
          },
        },
      });

      if (!artwork) throw new NotFoundException('Artwork not found.');

      const isOwnerOrAdmin =
        actor && (actor.userId === artwork.artistId || actor.role === UserRole.ADMIN);
      if (actor && !isOwnerOrAdmin) {
        if (!artwork.auctionEndAt || artwork.auctionEndAt > new Date()) {
          throw new ForbiddenException('Only the artist or an admin can finalize early.');
        }
      }

      if (artwork.status === ArtworkStatus.RESERVED || artwork.status === ArtworkStatus.SOLD) {
        throw new ConflictException(`Artwork is already ${artwork.status}.`);
      }

      const topBid = artwork.bidsOffers[0];
      const reservePrice = artwork.reservePrice ? Number(artwork.reservePrice.toString()) : null;
      const topAmount = topBid ? Number(topBid.amount.toString()) : 0;
      const reserveMet = Boolean(topBid) && (reservePrice === null || topAmount >= reservePrice);

      if (!topBid || !reserveMet) {
        await this.prisma.$transaction(async (tx) => {
          if (topBid) {
            await tx.bidOffer.update({
              where: { bidId: topBid.bidId },
              data: { bidStatus: PrismaBidOfferStatus.EXPIRED },
            });
          }
          await tx.artwork.update({
            where: { artworkId },
            data: { status: PrismaArtworkStatus.AVAILABLE },
          });
        });

        await this.searchService.syncArtworkById(artworkId);
        this.broadcaster.emitAuctionClosed({
          artworkId,
          won: false,
          winningBidId: null,
          winningCustomerId: null,
          orderId: null,
          finalAmount: null,
        });

        return { won: false, order: null, winningBidId: null };
      }

      const order = await this.createWinningOrder({
        artworkId,
        winningCustomerId: topBid.customerId,
        finalAmount: topAmount,
        winningBidId: topBid.bidId,
        winningBidStatus: PrismaBidOfferStatus.WON,
      });

      this.broadcaster.emitAuctionClosed({
        artworkId,
        won: true,
        winningBidId: topBid.bidId,
        winningCustomerId: topBid.customerId,
        orderId: order.orderId,
        finalAmount: topAmount,
      });

      return { won: true, order, winningBidId: topBid.bidId };
    } finally {
      await this.redisLock.releaseLock(lockKey, lockToken);
    }
  }

  async submitOffer(
    artworkId: string,
    customerId: string,
    dto: SubmitOfferDto,
  ): Promise<BidOfferEventResponse> {
    const artwork = await this.prisma.artwork.findUnique({
      where: { artworkId },
      select: { artworkId: true, artistId: true, pricingMode: true, status: true },
    });

    if (!artwork) throw new NotFoundException('Artwork not found.');
    if (artwork.pricingMode !== PricingMode.VARIABLE) {
      throw new BadRequestException('Offers can only be submitted on VARIABLE-priced artworks.');
    }
    if (artwork.status !== ArtworkStatus.AVAILABLE && artwork.status !== ArtworkStatus.IN_AUCTION) {
      throw new ConflictException(`Artwork is currently ${artwork.status}.`);
    }
    if (artwork.artistId === customerId) {
      throw new ForbiddenException('Artists cannot submit offers on their own work.');
    }

    const created = (await this.prisma.bidOffer.create({
      data: {
        artworkId,
        customerId,
        amount: dto.amount.toFixed(2),
        type: PrismaBidOfferType.OFFER,
        bidStatus: PrismaBidOfferStatus.ACTIVE,
        message: dto.message?.trim() || null,
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
      },
      include: { customer: { select: { fullName: true } } },
    })) as unknown as HydratedBidOfferRow;

    const response = this.toBidOfferResponse(created);
    this.broadcaster.emitOfferUpdated(artworkId, response);
    return response;
  }

  async respondToOffer(
    offerId: string,
    artistId: string,
    dto: RespondOfferDto,
  ): Promise<{ offer: BidOfferEventResponse; order: OrderResponse | null }> {
    const existing = await this.prisma.bidOffer.findUnique({
      where: { bidId: offerId },
      include: {
        artwork: { select: { artworkId: true, artistId: true, status: true } },
        customer: { select: { fullName: true } },
      },
    });

    if (!existing) throw new NotFoundException('Offer not found.');
    if (existing.type !== BidOfferType.OFFER) {
      throw new BadRequestException('Only OFFERS can be negotiated.');
    }
    if (existing.artwork.artistId !== artistId) {
      throw new ForbiddenException('Only the owning artist can respond to this offer.');
    }
    if (existing.bidStatus !== BidOfferStatus.ACTIVE) {
      throw new ConflictException(`Offer is already ${existing.bidStatus}.`);
    }

    if (dto.action === OfferResponseAction.DECLINE) {
      const updated = (await this.prisma.bidOffer.update({
        where: { bidId: offerId },
        data: { bidStatus: PrismaBidOfferStatus.DECLINED },
        include: { customer: { select: { fullName: true } } },
      })) as unknown as HydratedBidOfferRow;
      const mapped = this.toBidOfferResponse(updated);
      this.broadcaster.emitOfferUpdated(existing.artworkId, mapped);
      return { offer: mapped, order: null };
    }

    if (dto.action === OfferResponseAction.COUNTER) {
      if (!dto.counterAmount || dto.counterAmount <= 0) {
        throw new BadRequestException('counterAmount is required when countering an offer.');
      }

      const counterRow = await this.prisma.$transaction(async (tx) => {
        await tx.bidOffer.update({
          where: { bidId: offerId },
          data: { bidStatus: PrismaBidOfferStatus.COUNTERED },
        });

        return (await tx.bidOffer.create({
          data: {
            artworkId: existing.artworkId,
            customerId: existing.customerId,
            amount: dto.counterAmount!.toFixed(2),
            type: PrismaBidOfferType.OFFER,
            bidStatus: PrismaBidOfferStatus.COUNTERED,
            parentOfferId: offerId,
            message: dto.message?.trim() || 'Artist counter-offer',
            expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
          },
          include: { customer: { select: { fullName: true } } },
        })) as unknown as HydratedBidOfferRow;
      });

      const mapped = this.toBidOfferResponse(counterRow);
      this.broadcaster.emitOfferUpdated(existing.artworkId, mapped);
      return { offer: mapped, order: null };
    }

    // ACCEPT binding customer offer -> convert directly into payable checkout order
    const amount = Number(existing.amount.toString());
    const order = await this.createWinningOrder({
      artworkId: existing.artworkId,
      winningCustomerId: existing.customerId,
      finalAmount: amount,
      winningBidId: offerId,
      winningBidStatus: PrismaBidOfferStatus.ACCEPTED,
    });

    const acceptedRow = (await this.prisma.bidOffer.findUnique({
      where: { bidId: offerId },
      include: { customer: { select: { fullName: true } } },
    })) as unknown as HydratedBidOfferRow;
    const mapped = this.toBidOfferResponse(acceptedRow);
    this.broadcaster.emitOfferUpdated(existing.artworkId, mapped);
    this.broadcaster.emitAuctionClosed({
      artworkId: existing.artworkId,
      won: true,
      winningBidId: offerId,
      winningCustomerId: existing.customerId,
      orderId: order.orderId,
      finalAmount: amount,
    });

    return { offer: mapped, order };
  }

  async acceptCounterOffer(
    offerId: string,
    customerId: string,
  ): Promise<{ offer: BidOfferEventResponse; order: OrderResponse }> {
    const existing = await this.prisma.bidOffer.findUnique({
      where: { bidId: offerId },
      include: { customer: { select: { fullName: true } } },
    });

    if (!existing) throw new NotFoundException('Counter-offer not found.');
    if (existing.customerId !== customerId) {
      throw new ForbiddenException('You cannot accept another collector counter-offer.');
    }
    if (!existing.parentOfferId || existing.bidStatus !== BidOfferStatus.COUNTERED) {
      throw new BadRequestException('Only active artist counter-offers can be accepted here.');
    }

    const amount = Number(existing.amount.toString());
    const order = await this.createWinningOrder({
      artworkId: existing.artworkId,
      winningCustomerId: customerId,
      finalAmount: amount,
      winningBidId: offerId,
      winningBidStatus: PrismaBidOfferStatus.ACCEPTED,
    });

    const updated = (await this.prisma.bidOffer.findUnique({
      where: { bidId: offerId },
      include: { customer: { select: { fullName: true } } },
    })) as unknown as HydratedBidOfferRow;
    const mapped = this.toBidOfferResponse(updated);
    this.broadcaster.emitOfferUpdated(existing.artworkId, mapped);
    this.broadcaster.emitAuctionClosed({
      artworkId: existing.artworkId,
      won: true,
      winningBidId: offerId,
      winningCustomerId: customerId,
      orderId: order.orderId,
      finalAmount: amount,
    });

    return { offer: mapped, order };
  }

  async listArtistOfferInbox(artistId: string): Promise<ArtistOfferInboxItem[]> {
    const offers = await this.prisma.bidOffer.findMany({
      where: {
        type: PrismaBidOfferType.OFFER,
        artwork: { artistId },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        customer: { select: { fullName: true } },
        artwork: {
          select: {
            title: true,
            slug: true,
            status: true,
            basePrice: true,
            currency: true,
          },
        },
      },
    });

    return offers.map((row) => ({
      offer: this.toBidOfferResponse(row as unknown as HydratedBidOfferRow),
      artworkTitle: row.artwork.title,
      artworkSlug: row.artwork.slug,
      artworkStatus: row.artwork.status as ArtworkStatus,
      basePrice: Number(row.artwork.basePrice.toString()),
      currency: row.artwork.currency,
    }));
  }

  private async createWinningOrder(params: {
    artworkId: string;
    winningCustomerId: string;
    finalAmount: number;
    winningBidId: string;
    winningBidStatus: PrismaBidOfferStatus;
  }): Promise<OrderResponse> {
    const lockKey = `lock:artwork:${params.artworkId}`;
    const lockToken = await this.redisLock.acquireLock(lockKey, DEFAULT_CHECKOUT_LOCK_SECONDS);
    if (!lockToken) {
      throw new ConflictException('Artwork is already locked for checkout.');
    }

    try {
      const artwork = await this.prisma.artwork.findUnique({
        where: { artworkId: params.artworkId },
        include: {
          primaryCategory: { select: { commissionRatePercent: true } },
        },
      });
      if (!artwork) throw new NotFoundException('Artwork not found.');

      const defaultAddress = await this.prisma.address.findFirst({
        where: { userId: params.winningCustomerId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      });

      const shipping = estimateFineArtShipping(
        [
          {
            artistId: artwork.artistId,
            unitPrice: params.finalAmount,
            widthCm: Number(artwork.widthCm.toString()),
            heightCm: Number(artwork.heightCm.toString()),
          },
        ],
        defaultAddress?.countryCode ?? 'US',
      );

      const defaultCommission = await this.resolveDefaultCommissionPercent();
      const categoryRate = artwork.primaryCategory?.commissionRatePercent
        ? Number(artwork.primaryCategory.commissionRatePercent.toString())
        : null;
      const split = computeCommissionSplit(params.finalAmount, categoryRate ?? defaultCommission);

      const totalAmount = Number((params.finalAmount + shipping.totalShippingAmount).toFixed(2));
      const reservationExpiresAt = new Date(Date.now() + DEFAULT_CHECKOUT_LOCK_SECONDS * 1000);
      const orderNumber = `ORD-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;

      const createdOrder = await this.prisma.$transaction(async (tx) => {
        const reserved = await tx.artwork.updateMany({
          where: {
            artworkId: params.artworkId,
            status: { in: [PrismaArtworkStatus.AVAILABLE, PrismaArtworkStatus.IN_AUCTION] },
          },
          data: { status: PrismaArtworkStatus.RESERVED },
        });
        if (reserved.count !== 1) {
          throw new ConflictException('Artwork could not be reserved for winning order.');
        }

        await tx.bidOffer.update({
          where: { bidId: params.winningBidId },
          data: { bidStatus: params.winningBidStatus },
        });

        await tx.bidOffer.updateMany({
          where: {
            artworkId: params.artworkId,
            bidId: { not: params.winningBidId },
            bidStatus: PrismaBidOfferStatus.ACTIVE,
          },
          data: { bidStatus: PrismaBidOfferStatus.DECLINED },
        });

        return tx.order.create({
          data: {
            orderNumber,
            customerId: params.winningCustomerId,
            artworkId: params.artworkId,
            shippingAddressId: defaultAddress?.addressId ?? null,
            shippingAddressSnapshot: defaultAddress
              ? (defaultAddress as unknown as object)
              : undefined,
            subtotalAmount: params.finalAmount.toFixed(2),
            framingCratingFee: '0.00',
            shippingAmount: shipping.totalShippingAmount.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            currency: artwork.currency,
            orderStatus: PrismaOrderStatus.PENDING_PAYMENT,
            reservationExpiresAt,
            items: {
              create: [
                {
                  artworkId: params.artworkId,
                  artistId: artwork.artistId,
                  unitPrice: params.finalAmount.toFixed(2),
                  framingCratingFee: '0.00',
                  commissionRatePercent: split.commissionRatePercent.toFixed(2),
                  platformFee: split.platformFee.toFixed(2),
                  artistNet: split.artistNet.toFixed(2),
                },
              ],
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
      });

      await this.searchService.syncArtworkById(params.artworkId);

      return this.commerceService.toOrderResponse(
        createdOrder as unknown as Parameters<CommerceService['toOrderResponse']>[0],
      );
    } catch (error) {
      await this.redisLock.releaseLock(lockKey, lockToken);
      throw error;
    }
  }

  private async resolveAntiSnipingSeconds(): Promise<number> {
    try {
      const setting = await this.prisma.platformSetting.findUnique({
        where: { key: 'auction_anti_sniping_seconds' },
      });
      if (setting) {
        const parsed = Number(setting.value);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    } catch {
      // Fallback to 120 seconds
    }
    return DEFAULT_ANTI_SNIPING_SECONDS;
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
    return 15;
  }

  private toBidOfferResponse(row: HydratedBidOfferRow): BidOfferEventResponse {
    return {
      bidId: row.bidId,
      artworkId: row.artworkId,
      customerId: row.customerId,
      customerName: row.customer.fullName,
      amount: Number(row.amount.toString()),
      type: row.type as BidOfferType,
      bidStatus: row.bidStatus as BidOfferStatus,
      parentOfferId: row.parentOfferId,
      message: row.message,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
