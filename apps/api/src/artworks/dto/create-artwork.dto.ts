import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PricingMode } from '@art-gallery/shared';

function parseStringArrayInput({ value }: { value: unknown }): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item).trim()).filter(Boolean);
        }
      } catch {
        // Fallback to comma-splitting below.
      }
    }
    return trimmed
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateArtworkDto {
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  title!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(10)
  @MaxLength(4000)
  description!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  medium!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  substrate!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  widthCm!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  heightCm!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  depthCm?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1400)
  @Max(2100)
  yearCreated!: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  editionInfo?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(1000)
  provenance?: string;

  @Transform(parseStringArrayInput)
  @IsArray()
  @ArrayMinSize(1, { message: 'At least one scientific category ID is required.' })
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  categoryIds!: string[];

  @IsOptional()
  @IsUUID('4')
  primaryCategoryId?: string;

  @IsEnum(PricingMode)
  pricingMode!: PricingMode;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  basePrice!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  reservePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  minBidIncrement?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsDateString()
  auctionStartAt?: string;

  @IsOptional()
  @IsDateString()
  auctionEndAt?: string;

  @IsOptional()
  @Transform(parseStringArrayInput)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @Transform(parseStringArrayInput)
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  dominantColors?: string[];
}
