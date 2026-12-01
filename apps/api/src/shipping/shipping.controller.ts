import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type {
  AuthenticatedUser,
  ShipmentResponse,
  TrackingWebhookResult,
} from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import type { Request, Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateShipmentLabelDto, SimulateTrackingEventDto } from './dto/shipping.dto';
import { ShippingService } from './shipping.service';

@Controller('shipments')
export class ShippingController {
  constructor(@Inject(ShippingService) private readonly shippingService: ShippingService) {}

  @Post('orders/:orderId/label')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST, UserRole.ADMIN)
  async createLabel(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateShipmentLabelDto,
  ): Promise<ShipmentResponse> {
    return this.shippingService.createLabelAuthorized(orderId, actor.userId, actor.role, dto);
  }

  @Get('orders/:orderId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ARTIST, UserRole.ADMIN)
  async getOrderShipments(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<ShipmentResponse[]> {
    return this.shippingService.getOrderShipments(orderId, actor.userId, actor.role);
  }

  @Get('artist/queue')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async getArtistQueue(@CurrentUser() artist: AuthenticatedUser): Promise<ShipmentResponse[]> {
    return this.shippingService.getArtistShippingQueue(artist.userId);
  }

  @Post('webhooks/courier')
  @HttpCode(HttpStatus.OK)
  async courierWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-shippo-signature') signature: string | undefined,
  ): Promise<TrackingWebhookResult> {
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.shippingService.ingestCourierWebhook(rawBody, signature);
  }

  @Post(':shipmentId/sandbox/track')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST, UserRole.ADMIN)
  async simulateTracking(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: SimulateTrackingEventDto,
  ): Promise<TrackingWebhookResult> {
    return this.shippingService.simulateSandboxTrackingUpdate(
      shipmentId,
      actor.userId,
      actor.role,
      dto,
    );
  }

  @Get(':shipmentId/coa.pdf')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ARTIST, UserRole.ADMIN)
  async downloadCoaPdf(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    const doc = await this.shippingService.generateDocumentPdf(
      shipmentId,
      'coa',
      actor.userId,
      actor.role,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
    res.send(doc.buffer);
  }

  @Get(':shipmentId/invoice.pdf')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ARTIST, UserRole.ADMIN)
  async downloadInvoicePdf(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    const doc = await this.shippingService.generateDocumentPdf(
      shipmentId,
      'invoice',
      actor.userId,
      actor.role,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
    res.send(doc.buffer);
  }

  @Get(':shipmentId/label.pdf')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST, UserRole.ADMIN)
  async downloadLabelPdf(
    @Param('shipmentId', ParseUUIDPipe) shipmentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    const doc = await this.shippingService.generateDocumentPdf(
      shipmentId,
      'label',
      actor.userId,
      actor.role,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${doc.filename}"`);
    res.send(doc.buffer);
  }
}
