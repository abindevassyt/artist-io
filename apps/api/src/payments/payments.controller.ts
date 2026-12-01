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
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type {
  AuthenticatedUser,
  CheckoutPaymentSessionResponse,
  PaymentLedgerEntryResponse,
  WebhookSettlementResult,
} from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateCheckoutSessionDto, SandboxSettleDto } from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly paymentsService: PaymentsService) {}

  @Post('checkout-session')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async createCheckoutSession(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: CreateCheckoutSessionDto,
  ): Promise<CheckoutPaymentSessionResponse> {
    return this.paymentsService.createCheckoutSession(customer.userId, dto);
  }

  @Post('sandbox/settle')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  async settleSandboxOrder(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: SandboxSettleDto,
  ): Promise<WebhookSettlementResult> {
    return this.paymentsService.simulateSandboxStripeSettlement(customer.userId, dto.orderId);
  }

  @Post('webhooks/stripe')
  @HttpCode(HttpStatus.OK)
  async stripeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ): Promise<WebhookSettlementResult> {
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.paymentsService.handleStripeWebhook(rawBody, signature);
  }

  @Post('webhooks/razorpay')
  @HttpCode(HttpStatus.OK)
  async razorpayWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
  ): Promise<WebhookSettlementResult> {
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    return this.paymentsService.handleRazorpayWebhook(rawBody, signature);
  }

  @Get('artist/ledger')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async getArtistLedger(
    @CurrentUser() artist: AuthenticatedUser,
  ): Promise<PaymentLedgerEntryResponse[]> {
    return this.paymentsService.getArtistEscrowLedger(artist.userId);
  }

  @Get('orders/:orderId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  async getOrderPayments(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<PaymentLedgerEntryResponse[]> {
    return this.paymentsService.getOrderPayments(orderId, actor.userId, actor.role);
  }
}
