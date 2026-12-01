export interface CommissionSplitInput {
  grossAmountCents: number;
  platformCommissionPercent: number;
  gatewayFeeCents?: number;
}

export interface CommissionSplitBreakdown {
  grossAmountCents: number;
  platformCommissionPercent: number;
  platformFeeCents: number;
  gatewayFeeCents: number;
  artistNetCents: number;
}

export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string | string[];
  timestamp: string;
  path: string;
}
