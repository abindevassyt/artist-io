import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { GalleryVisibility } from '@art-gallery/shared';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateGalleryDto {
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  galleryName!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(GalleryVisibility)
  visibility?: GalleryVisibility;
}

export class UpdateGalleryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  galleryName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(GalleryVisibility)
  visibility?: GalleryVisibility;

  @IsOptional()
  @IsBoolean()
  regenerateShareToken?: boolean;
}

export class AddGalleryItemDto {
  @IsUUID('4')
  artworkId!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class ReorderGalleryItemsDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  artworkIds!: string[];
}
