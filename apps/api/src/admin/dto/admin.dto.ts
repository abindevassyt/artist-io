import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ArtworkStatus, DisputeStatus, KycStatus, TaxonomyAxis } from '@art-gallery/shared';
import type { EscrowOverrideAction } from '@art-gallery/shared';

export class UpdateArtistKycDto {
  @IsEnum(KycStatus)
  kycStatus!: KycStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  payoutAccountId?: string;
}

export class ModerateArtworkDto {
  @IsEnum(ArtworkStatus)
  status!: ArtworkStatus;
}

export class CreateCategoryDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsString()
  @MaxLength(100)
  slug!: string;

  @IsEnum(TaxonomyAxis)
  taxonomyAxis!: TaxonomyAxis;

  @IsOptional()
  @IsUUID('4')
  parentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  commissionRatePercent?: number | null;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @IsOptional()
  @IsEnum(TaxonomyAxis)
  taxonomyAxis?: TaxonomyAxis;

  @IsOptional()
  @IsUUID('4')
  parentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  commissionRatePercent?: number | null;
}

export class UpdateGlobalCommissionDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  defaultCommissionPercent!: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(15)
  estimatedGatewayFeePercent?: number;
}

export class OpenDisputeDto {
  @IsUUID('4')
  orderId!: string;

  @IsOptional()
  @IsUUID('4')
  shipmentId?: string;

  @IsString()
  @MaxLength(120)
  reason!: string;

  @IsString()
  @MaxLength(1500)
  description!: string;

  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  evidenceUrls?: string[];
}

export class ResolveDisputeDto {
  @IsEnum(DisputeStatus)
  status!: DisputeStatus;

  @IsString()
  @MaxLength(1500)
  resolutionNotes!: string;

  @IsOptional()
  @IsEnum(['RELEASE_ESCROW', 'REFUND_BUYER'])
  escrowAction?: EscrowOverrideAction;
}

export class EscrowOverrideDto {
  @IsEnum(['RELEASE_ESCROW', 'REFUND_BUYER'])
  action!: EscrowOverrideAction;

  @IsString()
  @MaxLength(500)
  reason!: string;
}
