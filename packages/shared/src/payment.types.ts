import { OrderStatus, PaymentStatus } from './enums';

export type PaymentProvider = 'STRIPE' | 'RAZORPAY';
export type PaymentMethodChannel = 'CARD' | 'UPI' | 'NET_BANKING' | 'WALLET';

export interface CheckoutPaymentSessionResponse {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  provider: PaymentProvider;
  paymentMethodChannel: PaymentMethodChannel;
  providerPaymentIntentId: string;
  clientSecret: string;
  sandboxMode: boolean;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
  commissionRatePercent: number;
  currency: string;
  paymentStatus: PaymentStatus;
}

export interface PaymentLedgerEntryResponse {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  artworkId: string | null;
  artworkTitle: string | null;
  provider: string;
  providerPaymentIntentId: string | null;
  providerWebhookEventId: string | null;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
  commissionRatePercent: number;
  currency: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  escrowReleasedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface WebhookSettlementResult {
  received: boolean;
  idempotent: boolean;
  paymentId: string;
  orderId: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  grossAmount: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
}
