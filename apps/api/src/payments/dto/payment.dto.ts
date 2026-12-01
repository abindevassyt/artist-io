import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import type { PaymentMethodChannel, PaymentProvider } from '@art-gallery/shared';

export class CreateCheckoutSessionDto {
  @IsUUID('4')
  orderId!: string;

  @IsOptional()
  @IsEnum(['STRIPE', 'RAZORPAY'])
  provider?: PaymentProvider;

  @IsOptional()
  @IsEnum(['CARD', 'UPI', 'NET_BANKING', 'WALLET'])
  paymentMethodChannel?: PaymentMethodChannel;
}

export class SandboxSettleDto {
  @IsUUID('4')
  orderId!: string;
}
