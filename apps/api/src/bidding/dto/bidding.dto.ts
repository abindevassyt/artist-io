import { Transform, Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export enum OfferResponseAction {
  ACCEPT = 'ACCEPT',
  COUNTER = 'COUNTER',
  DECLINE = 'DECLINE',
}

export class PlaceBidDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;
}

export class SubmitOfferDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  message?: string;
}

export class RespondOfferDto {
  @IsEnum(OfferResponseAction)
  action!: OfferResponseAction;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  counterAmount?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  message?: string;
}
