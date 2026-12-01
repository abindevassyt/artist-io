import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimLower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class RegisterCustomerDto {
  @Transform(trimLower)
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long.' })
  @MaxLength(128)
  password!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName!: string;
}

export class RegisterArtistDto {
  @Transform(trimLower)
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long.' })
  @MaxLength(128)
  password!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName!: string;

  @Transform(trimString)
  @IsString()
  @MinLength(20, { message: 'Artist biography must be at least 20 characters.' })
  @MaxLength(2000)
  artistBio!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'At least one portfolio link is required.' })
  @ArrayMaxSize(5)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { each: true })
  portfolioUrls!: string[];

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  payoutAccountId?: string;
}

export class LoginDto {
  @Transform(trimLower)
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class UpdateArtistOnboardingDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(20, { message: 'Artist biography must be at least 20 characters.' })
  @MaxLength(2000)
  artistBio?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { each: true })
  portfolioUrls?: string[];

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  payoutAccountId?: string;
}
