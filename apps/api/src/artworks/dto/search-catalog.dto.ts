import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { ArtworkOrientation, CatalogSortOption, PricingMode } from '@art-gallery/shared';

const trimOptional = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class SearchCatalogDto {
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  q?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  category?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  movement?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  mediumCategory?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  subject?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  color?: string;

  @IsOptional()
  @IsEnum(ArtworkOrientation)
  orientation?: ArtworkOrientation;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minWidthCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxWidthCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minHeightCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxHeightCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @IsOptional()
  @IsEnum(PricingMode)
  pricingMode?: PricingMode;

  @IsOptional()
  @IsEnum(['newest', 'price_asc', 'price_desc'])
  sort?: CatalogSortOption;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  limit?: number;
}
