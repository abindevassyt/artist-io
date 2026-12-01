import { BadRequestException, Injectable } from '@nestjs/common';
import { ArtworkOrientation } from '@art-gallery/shared';
import sharp, { type Metadata } from 'sharp';

export interface ProcessedArtworkImages {
  originalExtension: string;
  originalContentType: string;
  originalWidth: number;
  originalHeight: number;
  orientation: ArtworkOrientation;
  dominantHex: string;
  thumbAvif: Buffer;
  thumbWebp: Buffer;
  cardWebp: Buffer;
  zoomWatermarkedWebp: Buffer;
}

@Injectable()
export class ImageProcessorService {
  async processArtworkImage(
    originalBuffer: Buffer,
    artistDisplayName: string,
  ): Promise<ProcessedArtworkImages> {
    if (!originalBuffer || originalBuffer.length === 0) {
      throw new BadRequestException('Uploaded artwork image file is empty.');
    }

    let metadata: Metadata;
    try {
      metadata = await sharp(originalBuffer, { limitInputPixels: 268402689 }).metadata();
    } catch {
      throw new BadRequestException('Uploaded file is not a valid supported image.');
    }

    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    const format = metadata.format;

    if (!format || width < 100 || height < 100) {
      throw new BadRequestException(
        'Artwork image must be a valid PNG, JPEG, TIFF, WebP, or AVIF copy at least 100x100 pixels.',
      );
    }

    const supportedFormats = new Set(['jpeg', 'png', 'tiff', 'webp', 'avif']);
    if (!supportedFormats.has(format)) {
      throw new BadRequestException(`Unsupported image format: ${format}`);
    }

    const orientation = this.detectOrientation(width, height);
    const stats = await sharp(originalBuffer).stats();
    const dominantHex = this.rgbToHex(stats.dominant.r, stats.dominant.g, stats.dominant.b);

    const zoomTargetWidth = Math.min(width, 2400);
    const zoomTargetHeight = Math.min(height, 2400);
    const watermarkTile = this.buildWatermarkTileSvg(artistDisplayName);

    const [thumbAvif, thumbWebp, cardWebp, zoomWatermarkedWebp] = await Promise.all([
      sharp(originalBuffer)
        .rotate()
        .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
        .avif({ quality: 65 })
        .toBuffer(),

      sharp(originalBuffer)
        .rotate()
        .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer(),

      sharp(originalBuffer)
        .rotate()
        .resize(900, 900, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer(),

      sharp(originalBuffer)
        .rotate()
        .resize(zoomTargetWidth, zoomTargetHeight, { fit: 'inside', withoutEnlargement: true })
        .composite([
          {
            input: watermarkTile,
            tile: true,
            blend: 'over',
          },
        ])
        .webp({ quality: 88 })
        .toBuffer(),
    ]);

    return {
      originalExtension: format === 'jpeg' ? 'jpg' : format,
      originalContentType: `image/${format === 'jpeg' ? 'jpeg' : format}`,
      originalWidth: width,
      originalHeight: height,
      orientation,
      dominantHex,
      thumbAvif,
      thumbWebp,
      cardWebp,
      zoomWatermarkedWebp,
    };
  }

  private detectOrientation(width: number, height: number): ArtworkOrientation {
    const ratio = width / height;
    if (ratio >= 1.8) return ArtworkOrientation.PANORAMIC;
    if (ratio > 1.08) return ArtworkOrientation.LANDSCAPE;
    if (ratio < 0.92) return ArtworkOrientation.PORTRAIT;
    return ArtworkOrientation.SQUARE;
  }

  private rgbToHex(r: number, g: number, b: number): string {
    const toHex = (value: number) =>
      Math.max(0, Math.min(255, Math.round(value)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  private buildWatermarkTileSvg(artistDisplayName: string): Buffer {
    const safeName = artistDisplayName
      .replace(/[<>&"']/g, '')
      .slice(0, 32)
      .trim();
    const label = `© Atelier Ledger · ${safeName || 'Protected Preview'}`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220">
      <g transform="rotate(-24 160 110)">
        <text x="16" y="100" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="600" fill="rgba(255,255,255,0.28)" stroke="rgba(23,23,23,0.18)" stroke-width="0.6">
          ${label}
        </text>
      </g>
    </svg>`;

    return Buffer.from(svg, 'utf8');
  }
}
