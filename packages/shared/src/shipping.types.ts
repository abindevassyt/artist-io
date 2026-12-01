import type { OrderStatus, ShippingStatus } from './enums';

export type ShippingProvider = 'SHIPPO' | 'SHIPROCKET' | 'EASYPOST';

export interface TrackingEventEntry {
  status: ShippingStatus;
  location: string;
  description: string;
  occurredAt: string;
}

export interface PackingGuidelineSummary {
  artworkId: string;
  artworkTitle: string;
  dimensionsCm: string;
  cratingRequired: boolean;
  framingIncluded: boolean;
  instructions: string[];
}

export interface ShipmentResponse {
  shipmentId: string;
  orderId: string;
  orderNumber: string;
  carrier: string;
  serviceLevel: string | null;
  trackingNumber: string | null;
  labelUrl: string | null;
  insuredValue: number;
  shippingStatus: ShippingStatus;
  packingGuidelinesSentAt: string | null;
  packingGuidelines: PackingGuidelineSummary[];
  coaPdfUrl: string | null;
  invoicePdfUrl: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  trackingEvents: TrackingEventEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface TrackingWebhookResult {
  received: boolean;
  shipmentId: string;
  orderId: string;
  shippingStatus: ShippingStatus;
  orderStatus: OrderStatus;
  escrowReleased: boolean;
  releasedPaymentIds: string[];
}
