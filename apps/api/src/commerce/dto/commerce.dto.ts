import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateAddressDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(60)
  label?: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  recipientName!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  line1!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(200)
  line2?: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  city!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  state!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(20)
  postalCode!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(2, 2)
  countryCode!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class AddToCartDto {
  @IsUUID('4')
  artworkId!: string;

  @IsOptional()
  @IsBoolean()
  includeFraming?: boolean;

  @IsOptional()
  @IsBoolean()
  includeCrating?: boolean;
}

export class UpdateCartItemDto {
  @IsOptional()
  @IsBoolean()
  includeFraming?: boolean;

  @IsOptional()
  @IsBoolean()
  includeCrating?: boolean;
}

export class EstimateCartDto {
  @IsOptional()
  @IsUUID('4')
  addressId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(2, 2)
  countryCode?: string;
}

export class CheckoutOrderDto {
  @IsOptional()
  @IsUUID('4')
  shippingAddressId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  artworkIds?: string[];
}
