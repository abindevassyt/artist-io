import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ShippingStatus } from '@art-gallery/shared';
import type { ShippingProvider } from '@art-gallery/shared';

export class CreateShipmentLabelDto {
  @IsOptional()
  @IsEnum(['SHIPPO', 'SHIPROCKET', 'EASYPOST'])
  provider?: ShippingProvider;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  carrier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  serviceLevel?: string;
}

export class SimulateTrackingEventDto {
  @IsEnum(ShippingStatus)
  status!: ShippingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}
