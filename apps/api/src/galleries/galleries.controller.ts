import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedUser, CustomerGalleryResponse } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  AddGalleryItemDto,
  CreateGalleryDto,
  ReorderGalleryItemsDto,
  UpdateGalleryDto,
} from './dto/gallery.dto';
import { GalleriesService } from './galleries.service';

@Controller('galleries')
export class GalleriesController {
  constructor(@Inject(GalleriesService) private readonly galleriesService: GalleriesService) {}

  // Public read-only shared gallery link — intentionally accessible without login
  @Get('shared/:shareToken')
  async getSharedGallery(
    @Param('shareToken') shareToken: string,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.getSharedGalleryByToken(shareToken);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async listMyGalleries(
    @CurrentUser() customer: AuthenticatedUser,
  ): Promise<CustomerGalleryResponse[]> {
    return this.galleriesService.listCustomerGalleries(customer.userId);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async createGallery(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: CreateGalleryDto,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.createGallery(customer.userId, dto);
  }

  @Patch(':galleryId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async updateGallery(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('galleryId', ParseUUIDPipe) galleryId: string,
    @Body() dto: UpdateGalleryDto,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.updateGallery(customer.userId, galleryId, dto);
  }

  @Delete(':galleryId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async deleteGallery(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('galleryId', ParseUUIDPipe) galleryId: string,
  ): Promise<{ deleted: boolean }> {
    return this.galleriesService.deleteGallery(customer.userId, galleryId);
  }

  @Post(':galleryId/items')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async addItem(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('galleryId', ParseUUIDPipe) galleryId: string,
    @Body() dto: AddGalleryItemDto,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.addItem(customer.userId, galleryId, dto);
  }

  @Delete(':galleryId/items/:artworkId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async removeItem(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('galleryId', ParseUUIDPipe) galleryId: string,
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.removeItem(customer.userId, galleryId, artworkId);
  }

  @Patch(':galleryId/reorder')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async reorderItems(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('galleryId', ParseUUIDPipe) galleryId: string,
    @Body() dto: ReorderGalleryItemsDto,
  ): Promise<CustomerGalleryResponse> {
    return this.galleriesService.reorderItems(customer.userId, galleryId, dto);
  }
}
