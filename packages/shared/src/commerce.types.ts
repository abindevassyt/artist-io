import { ArtworkResponse } from './artwork.types';
import { OrderStatus } from './enums';

export interface AddressDto {
  addressId: string;
  userId: string;
  label: string;
  recipientName: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
  phone: string | null;
  isDefault: boolean;
}

export interface CartItemResponse {
  cartItemId: string;
  artworkId: string;
  includeFraming: boolean;
  includeCrating: boolean;
  framingCratingFee: number;
  artwork: ArtworkResponse;
}

export interface ShippingEstimateBreakdown {
  carrierRate: number;
  transitInsuranceFee: number;
  multiArtistHandlingFee: number;
  totalShippingAmount: number;
  estimatedTransitDays: string;
  currency: string;
}

export interface CartSummaryResponse {
  items: CartItemResponse[];
  artistCount: number;
  subtotalAmount: number;
  framingCratingFee: number;
  shippingEstimate: ShippingEstimateBreakdown;
  totalAmount: number;
  currency: string;
  selectedAddressId: string | null;
  addresses: AddressDto[];
}

export interface OrderItemResponse {
  orderItemId: string;
  artworkId: string;
  artworkTitle: string;
  artworkSlug: string;
  artistId: string;
  artistName: string;
  unitPrice: number;
  framingCratingFee: number;
  commissionRatePercent: number;
  platformFee: number;
  artistNet: number;
}

export interface OrderResponse {
  orderId: string;
  orderNumber: string;
  customerId: string;
  artworkId: string | null;
  subtotalAmount: number;
  framingCratingFee: number;
  shippingAmount: number;
  totalAmount: number;
  currency: string;
  orderStatus: OrderStatus;
  reservationExpiresAt: string | null;
  shippingAddressSnapshot: Record<string, unknown> | null;
  items: OrderItemResponse[];
  createdAt: string;
}
