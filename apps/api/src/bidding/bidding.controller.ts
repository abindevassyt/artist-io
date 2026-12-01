import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  ArtistOfferInboxItem,
  AuctionStateResponse,
  AuthenticatedUser,
  BidOfferEventResponse,
  OrderResponse,
} from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BiddingService } from './bidding.service';
import { PlaceBidDto, RespondOfferDto, SubmitOfferDto } from './dto/bidding.dto';

@Controller('bidding')
export class BiddingController {
  constructor(@Inject(BiddingService) private readonly biddingService: BiddingService) {}

  @Get('artist/inbox')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async getArtistOfferInbox(
    @CurrentUser() artist: AuthenticatedUser,
  ): Promise<ArtistOfferInboxItem[]> {
    return this.biddingService.listArtistOfferInbox(artist.userId);
  }

  @Get(':artworkId')
  async getPublicAuctionState(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
  ): Promise<AuctionStateResponse> {
    return this.biddingService.getAuctionState(artworkId);
  }

  @Get(':artworkId/my-state')
  @UseGuards(JwtAuthGuard)
  async getAuthenticatedAuctionState(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AuctionStateResponse> {
    return this.biddingService.getAuctionState(artworkId, user);
  }

  @Post(':artworkId/bids')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async placeBid(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: PlaceBidDto,
  ) {
    return this.biddingService.placeAuctionBid(artworkId, customer.userId, dto.amount);
  }

  @Post(':artworkId/finalize')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST, UserRole.ADMIN, UserRole.CUSTOMER)
  async finalizeAuction(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<{ won: boolean; order: OrderResponse | null; winningBidId: string | null }> {
    return this.biddingService.finalizeAuction(artworkId, actor);
  }

  @Post(':artworkId/offers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async submitOffer(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: SubmitOfferDto,
  ): Promise<BidOfferEventResponse> {
    return this.biddingService.submitOffer(artworkId, customer.userId, dto);
  }

  @Post('offers/:offerId/respond')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async respondToOffer(
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @CurrentUser() artist: AuthenticatedUser,
    @Body() dto: RespondOfferDto,
  ): Promise<{ offer: BidOfferEventResponse; order: OrderResponse | null }> {
    return this.biddingService.respondToOffer(offerId, artist.userId, dto);
  }

  @Post('offers/:offerId/accept-counter')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async acceptCounterOffer(
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @CurrentUser() customer: AuthenticatedUser,
  ): Promise<{ offer: BidOfferEventResponse; order: OrderResponse }> {
    return this.biddingService.acceptCounterOffer(offerId, customer.userId);
  }
}
