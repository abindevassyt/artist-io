import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  AdminArtistQueueItem,
  AdminArtworkQueueItem,
  AdminCategoryNode,
  AdminCommissionConfigResponse,
  AdminDisputeResponse,
  AuthenticatedUser,
  PaymentLedgerEntryResponse,
  PaymentStatus,
} from '@art-gallery/shared';
import { ArtworkStatus, KycStatus, UserRole } from '@art-gallery/shared';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminService } from './admin.service';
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

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminController {
  constructor(@Inject(AdminService) private readonly adminService: AdminService) {}

  // ---------------------------------------------------------------------------
  // Workspace 1: Artist KYC & Artwork Moderation Queue
  // ---------------------------------------------------------------------------

  @Get('artists/queue')
  async listArtistsQueue(
    @Query('kycStatus') kycStatus?: KycStatus,
  ): Promise<AdminArtistQueueItem[]> {
    return this.adminService.listArtistsQueue(kycStatus);
  }

  @Patch('artists/:userId/kyc')
  async updateArtistKyc(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateArtistKycDto,
  ): Promise<AdminArtistQueueItem> {
    return this.adminService.updateArtistKyc(userId, dto);
  }

  @Get('artworks/queue')
  async listArtworksQueue(
    @Query('status') status?: ArtworkStatus,
  ): Promise<AdminArtworkQueueItem[]> {
    return this.adminService.listArtworksModerationQueue(status);
  }

  @Patch('artworks/:artworkId/moderation')
  async moderateArtwork(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @Body() dto: ModerateArtworkDto,
  ): Promise<AdminArtworkQueueItem> {
    return this.adminService.moderateArtwork(artworkId, dto);
  }

  // ---------------------------------------------------------------------------
  // Workspace 2: Scientific Category Taxonomy Editor
  // ---------------------------------------------------------------------------

  @Get('categories')
  async listCategories(): Promise<AdminCategoryNode[]> {
    return this.adminService.listAdminCategories();
  }

  @Post('categories')
  async createCategory(@Body() dto: CreateCategoryDto): Promise<AdminCategoryNode> {
    return this.adminService.createCategory(dto);
  }

  @Patch('categories/:categoryId')
  async updateCategory(
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<AdminCategoryNode> {
    return this.adminService.updateCategory(categoryId, dto);
  }

  @Delete('categories/:categoryId')
  async deleteCategory(
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
  ): Promise<{ deleted: true; categoryId: string }> {
    return this.adminService.deleteCategory(categoryId);
  }

  // ---------------------------------------------------------------------------
  // Workspace 3: Commission Config & Financial Ledger CSV Export
  // ---------------------------------------------------------------------------

  @Get('commission-config')
  async getCommissionConfig(): Promise<AdminCommissionConfigResponse> {
    return this.adminService.getCommissionConfig();
  }

  @Patch('commission-config')
  async updateCommissionConfig(
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: UpdateGlobalCommissionDto,
  ): Promise<AdminCommissionConfigResponse> {
    return this.adminService.updateGlobalCommission(admin.userId, dto);
  }

  @Get('ledger')
  async getPlatformLedger(): Promise<PaymentLedgerEntryResponse[]> {
    return this.adminService.getPlatformLedger();
  }

  @Get('ledger/export.csv')
  async exportLedgerCsv(@Res() res: Response): Promise<void> {
    const csv = await this.adminService.exportLedgerCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="atelier-ledger-export.csv"');
    res.send(csv);
  }

  // ---------------------------------------------------------------------------
  // Workspace 4: Dispute Resolution & Manual Escrow Overrides
  // ---------------------------------------------------------------------------

  @Get('disputes')
  async listDisputes(): Promise<AdminDisputeResponse[]> {
    return this.adminService.listDisputes();
  }

  @Post('disputes/:disputeId/resolve')
  @HttpCode(HttpStatus.OK)
  async resolveDispute(
    @Param('disputeId', ParseUUIDPipe) disputeId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: ResolveDisputeDto,
  ): Promise<AdminDisputeResponse> {
    return this.adminService.resolveDispute(disputeId, admin.userId, dto);
  }

  @Post('payments/:paymentId/escrow-override')
  @HttpCode(HttpStatus.OK)
  async overrideEscrow(
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: EscrowOverrideDto,
  ): Promise<{ paymentId: string; paymentStatus: PaymentStatus; reason: string }> {
    return this.adminService.overrideEscrow(paymentId, dto);
  }
}

@Controller('disputes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER, UserRole.ARTIST, UserRole.ADMIN)
export class DisputesController {
  constructor(@Inject(AdminService) private readonly adminService: AdminService) {}

  @Post()
  async openDispute(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: OpenDisputeDto,
  ): Promise<AdminDisputeResponse> {
    return this.adminService.openDispute(actor.userId, actor.role, dto);
  }
}
