import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  KycStatus as PrismaKycStatus,
  TaxonomyAxis as PrismaTaxonomyAxis,
  UserRole as PrismaUserRole,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
import sharp from 'sharp';
import request from 'supertest';
import { ArtworksModule } from '../src/artworks/artworks.module';
import { AuthModule } from '../src/auth/auth.module';
import { MediaModule } from '../src/media/media.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SearchModule } from '../src/search/search.module';

interface MemoryCategory {
  categoryId: string;
  parentId: string | null;
  name: string;
  slug: string;
  taxonomyAxis: PrismaTaxonomyAxis;
  description: string | null;
  sortOrder: number;
}

class InMemoryArtworkPrismaService {
  private readonly users = new Map<string, Record<string, unknown>>();
  private readonly categories = new Map<string, MemoryCategory>();
  readonly artworks = new Map<string, Record<string, unknown>>();
  readonly artworkCategories: Array<{ artworkId: string; categoryId: string }> = [];

  constructor() {
    const seeded: MemoryCategory[] = [
      {
        categoryId: randomUUID(),
        parentId: null,
        name: 'Abstract Expressionism',
        slug: 'abstract-expressionism',
        taxonomyAxis: PrismaTaxonomyAxis.MOVEMENT,
        description: null,
        sortOrder: 1,
      },
      {
        categoryId: randomUUID(),
        parentId: null,
        name: 'Oil on Canvas',
        slug: 'oil-on-canvas',
        taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
        description: null,
        sortOrder: 2,
      },
      {
        categoryId: randomUUID(),
        parentId: null,
        name: 'Seascape & Maritime',
        slug: 'seascape-maritime',
        taxonomyAxis: PrismaTaxonomyAxis.SUBJECT,
        description: null,
        sortOrder: 3,
      },
    ];
    for (const cat of seeded) {
      this.categories.set(cat.categoryId, cat);
    }
  }

  getSeededCategoryIds(): string[] {
    return Array.from(this.categories.keys());
  }

  user = {
    findUnique: async ({ where }: { where: { userId?: string; email?: string } }) => {
      if (where.userId) return this.users.get(where.userId) ?? null;
      if (where.email) {
        for (const u of this.users.values()) {
          if (u.email === where.email) return u;
        }
      }
      return null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const now = new Date();
      const record = {
        userId: randomUUID(),
        role: PrismaUserRole.CUSTOMER,
        kycStatus: PrismaKycStatus.PENDING,
        payoutAccountId: null,
        artistBio: null,
        portfolioUrls: [],
        avatarUrl: null,
        refreshTokenHash: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      this.users.set(record.userId as string, record);
      return record;
    },
    update: async ({
      where,
      data,
    }: {
      where: { userId: string };
      data: Record<string, unknown>;
    }) => {
      const existing = this.users.get(where.userId);
      if (!existing) throw new Error('User not found');
      const updated = { ...existing, ...data, updatedAt: new Date() };
      this.users.set(where.userId, updated);
      return updated;
    },
  };

  category = {
    findMany: async ({ where }: { where?: { categoryId?: { in: string[] } } } = {}) => {
      const all = Array.from(this.categories.values());
      if (where?.categoryId?.in) {
        const allow = new Set(where.categoryId.in);
        return all.filter((c) => allow.has(c.categoryId));
      }
      return all;
    },
  };

  artwork = {
    findUnique: async ({ where }: { where: { artworkId?: string } }) => {
      if (!where.artworkId) return null;
      const record = this.artworks.get(where.artworkId);
      if (!record) return null;
      const linked = this.artworkCategories
        .filter((link) => link.artworkId === where.artworkId)
        .map((link) => ({ category: this.categories.get(link.categoryId)! }))
        .filter((item) => Boolean(item.category));
      return { ...record, artworkCategories: linked };
    },
  };

  $transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const tx = {
      artwork: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const now = new Date();
          const artist = this.users.get(data.artistId as string);
          const record: Record<string, unknown> = {
            ...data,
            viewCount: 0,
            createdAt: now,
            updatedAt: now,
            artist: { fullName: (artist?.fullName as string) ?? 'Unknown Artist' },
          };
          this.artworks.set(String(record.artworkId), record);
          return record;
        },
      },
      artworkCategory: {
        createMany: async ({
          data,
        }: {
          data: Array<{ artworkId: string; categoryId: string }>;
        }) => {
          this.artworkCategories.push(...data);
          return { count: data.length };
        },
      },
    };
    return fn(tx);
  };
}

describe('Artwork Upload Pipeline, Sharp Watermarking & Signed Previews', () => {
  let app: INestApplication;
  let prismaMock: InMemoryArtworkPrismaService;
  let tempStorageDir: string;
  let artistToken = '';
  let customerToken = '';

  before(async () => {
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'art-gallery-media-'));
    prismaMock = new InMemoryArtworkPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-artwork-upload',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-artwork-upload',
              MEDIA_SIGNING_SECRET: 'test-media-signing-secret-for-upload',
              LOCAL_MEDIA_ROOT: tempStorageDir,
            }),
          ],
        }),
        PrismaModule,
        MediaModule,
        SearchModule,
        AuthModule,
        ArtworksModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();

    const artistRes = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Elena Vance',
        email: 'elena.upload@studio.art',
        password: 'ArtistPassword123!',
        artistBio: 'Coastal oil painter working on large stretched Belgian linen canvases.',
        portfolioUrls: ['https://elenavance.example.com'],
      })
      .expect(201);
    artistToken = artistRes.body.accessToken as string;

    const customerRes = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Claire Dubois',
        email: 'claire.upload@collector.art',
        password: 'CollectorPassword123!',
      })
      .expect(201);
    customerToken = customerRes.body.accessToken as string;
  });

  after(async () => {
    await app.close();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  });

  it('rejects customer artwork upload with HTTP 403', async () => {
    const pngBuffer = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 40, g: 80, b: 120 } },
    })
      .png()
      .toBuffer();

    await request(app.getHttpServer())
      .post('/api/artworks')
      .set('Authorization', `Bearer ${customerToken}`)
      .field('title', 'Unauthorized Attempt')
      .field('description', 'Customer should not be permitted to upload artwork.')
      .field('medium', 'Oil')
      .field('substrate', 'Canvas')
      .field('widthCm', '50')
      .field('heightCm', '40')
      .field('yearCreated', '2026')
      .field('categoryIds', JSON.stringify(prismaMock.getSeededCategoryIds()))
      .field('pricingMode', 'FIXED')
      .field('basePrice', '500')
      .attach('file', pngBuffer, 'unauth.png')
      .expect(403);
  });

  it('stores lossless private original, generates watermarked WebP/AVIF previews, and serves signed URLs', async () => {
    const categoryIds = prismaMock.getSeededCategoryIds();
    const originalPngBuffer = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 30, g: 58, b: 95 } },
    })
      .png()
      .toBuffer();

    const uploadRes = await request(app.getHttpServer())
      .post('/api/artworks')
      .set('Authorization', `Bearer ${artistToken}`)
      .field('title', 'Monsoon Horizon No. 5')
      .field(
        'description',
        'Layered cold-pressed linseed oil and slate mineral pigment on Belgian linen.',
      )
      .field('medium', 'Oil')
      .field('substrate', 'Belgian Linen')
      .field('widthCm', '120')
      .field('heightCm', '80')
      .field('depthCm', '3.5')
      .field('yearCreated', '2026')
      .field('editionInfo', 'Unique Original')
      .field('provenance', 'Direct from Artist Studio')
      .field('categoryIds', JSON.stringify(categoryIds))
      .field('pricingMode', 'FIXED')
      .field('basePrice', '1250')
      .field('tags', 'coastal,impasto,seascape')
      .attach('file', originalPngBuffer, 'monsoon-horizon.png')
      .expect(201);

    const artwork = uploadRes.body;
    assert.equal(artwork.title, 'Monsoon Horizon No. 5');
    assert.equal(artwork.orientation, 'LANDSCAPE');
    assert.equal(artwork.status, 'PENDING_REVIEW');
    assert.equal(artwork.isWatermarked, true);
    assert.equal(artwork.categories.length, 3);
    assert.equal(artwork.originalS3Key, undefined, 'Private original key must never be exposed');
    assert.ok(artwork.media.thumbnailAvifUrl);
    assert.ok(artwork.media.thumbnailWebpUrl);
    assert.ok(artwork.media.cardUrl);
    assert.ok(artwork.media.zoomPreviewUrl);

    // Verify private lossless original exists on disk and matches exact uploaded bytes
    const storedRecord = prismaMock.artworks.get(artwork.artworkId as string);
    assert.ok(storedRecord);
    const originalS3Key = storedRecord.originalS3Key as string;
    const savedOriginalPath = path.join(tempStorageDir, 'private-originals', originalS3Key);
    const savedOriginalBytes = await fs.readFile(savedOriginalPath);
    assert.equal(Buffer.compare(savedOriginalBytes, originalPngBuffer), 0);

    // Verify PostgreSQL category join records were linked
    const linkedCategories = prismaMock.artworkCategories.filter(
      (link) => link.artworkId === artwork.artworkId,
    );
    assert.equal(linkedCategories.length, 3);

    // Verify signed zoom preview serves valid WebP image with watermark applied
    const previewRes = await request(app.getHttpServer())
      .get(artwork.media.zoomPreviewUrl as string)
      .expect(200);
    assert.equal(previewRes.headers['content-type'], 'image/webp');
    const previewMeta = await sharp(previewRes.body as Buffer).metadata();
    assert.equal(previewMeta.format, 'webp');
    assert.equal(previewMeta.width, 1200);

    // Verify watermarked preview differs from plain unwatermarked WebP conversion
    const unwatermarkedWebp = await sharp(originalPngBuffer).webp({ quality: 88 }).toBuffer();
    assert.notEqual(Buffer.compare(previewRes.body as Buffer, unwatermarkedWebp), 0);

    // Verify tampered signature or private-original path request returns HTTP 403
    const tamperedUrl = (artwork.media.zoomPreviewUrl as string).replace(
      /sig=[a-f0-9]+/,
      'sig=00000000000000000000000000000000',
    );
    await request(app.getHttpServer()).get(tamperedUrl).expect(403);

    await request(app.getHttpServer())
      .get(`/api/media/signed?key=${encodeURIComponent(originalS3Key)}&expires=9999999999&sig=abc`)
      .expect(403);
  });
});
