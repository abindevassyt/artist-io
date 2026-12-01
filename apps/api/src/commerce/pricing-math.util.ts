import type { ShippingEstimateBreakdown } from '@art-gallery/shared';

export function computeFramingCratingFee(
  widthCm: number,
  heightCm: number,
  includeFraming: boolean,
  includeCrating: boolean,
): number {
  let total = 0;
  const perimeterCm = 2 * (widthCm + heightCm);

  if (includeFraming) {
    // Archival museum framing scales with frame perimeter, minimum $75
    total += Math.max(75, Math.round(perimeterCm * 0.25));
  }
  if (includeCrating) {
    // Custom foam-lined fine-art crate
    total += Math.max(110, Math.round(perimeterCm * 0.3));
  }

  return Number(total.toFixed(2));
}

export function estimateFineArtShipping(
  items: Array<{
    artistId: string;
    unitPrice: number;
    widthCm: number;
    heightCm: number;
  }>,
  countryCode = 'US',
): ShippingEstimateBreakdown {
  if (items.length === 0) {
    return {
      carrierRate: 0,
      transitInsuranceFee: 0,
      multiArtistHandlingFee: 0,
      totalShippingAmount: 0,
      estimatedTransitDays: '5–8 business days',
      currency: 'USD',
    };
  }

  const normalizedCountry = countryCode.trim().toUpperCase();
  const isDomesticUsOrIn = normalizedCountry === 'US' || normalizedCountry === 'IN';
  const regionMultiplier = isDomesticUsOrIn ? 1.0 : 1.85;

  const baseCarrierSum = items.reduce((sum, item) => {
    const areaSqM = Math.max(0.25, (item.widthCm * item.heightCm) / 10000);
    return sum + Math.round((40 + areaSqM * 25) * regionMultiplier);
  }, 0);

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice, 0);
  // 0.8% fine-art transit insurance, minimum $15
  const transitInsuranceFee = Number(Math.max(15, subtotal * 0.008).toFixed(2));

  const distinctArtists = new Set(items.map((item) => item.artistId)).size;
  const multiArtistHandlingFee = distinctArtists > 1 ? (distinctArtists - 1) * 35 : 0;

  const totalShippingAmount = Number(
    (baseCarrierSum + transitInsuranceFee + multiArtistHandlingFee).toFixed(2),
  );

  return {
    carrierRate: Number(baseCarrierSum.toFixed(2)),
    transitInsuranceFee,
    multiArtistHandlingFee,
    totalShippingAmount,
    estimatedTransitDays: isDomesticUsOrIn
      ? '4–7 business days'
      : '7–12 business days (Air Freight)',
    currency: 'USD',
  };
}

export function computeCommissionSplit(
  grossAmount: number,
  commissionRatePercent: number,
  gatewayFee = 0,
): {
  grossAmount: number;
  commissionRatePercent: number;
  platformFee: number;
  gatewayFee: number;
  artistNet: number;
} {
  const grossCents = Math.round(grossAmount * 100);
  const platformFeeCents = Math.round(grossCents * (commissionRatePercent / 100));
  const gatewayFeeCents = Math.round(gatewayFee * 100);
  const artistNetCents = Math.max(0, grossCents - platformFeeCents - gatewayFeeCents);

  return {
    grossAmount: Number((grossCents / 100).toFixed(2)),
    commissionRatePercent: Number(commissionRatePercent.toFixed(2)),
    platformFee: Number((platformFeeCents / 100).toFixed(2)),
    gatewayFee: Number((gatewayFeeCents / 100).toFixed(2)),
    artistNet: Number((artistNetCents / 100).toFixed(2)),
  };
}
