import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ArtworkOrientation as PrismaOrientation,
  ArtworkStatus as PrismaArtworkStatus,
  PricingMode as PrismaPricingMode,
  TaxonomyAxis as PrismaTaxonomyAxis,
} from '@prisma/client';
import cookieParser from 'cookie-parser';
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

interface MemoryArtwork {
  artworkId: string;
  artistId: string;
  categoryId: string;
  title: string;
  slug: string;
  description: string;
  medium: string;
  substrate: string;
  dimensionsCm: string;
  widthCm: string;
  heightCm: string;
  depthCm: string | null;
  orientation: PrismaOrientation;
  dominantColors: string[];
  yearCreated: number;
  editionInfo: string;
  provenance: string | null;
  tags: string[];
  pricingMode: PrismaPricingMode;
  basePrice: string;
  reservePrice: string | null;
  minBidIncrement: string | null;
  currency: string;
  status: PrismaArtworkStatus;
  auctionStartAt: Date | null;
  auctionEndAt: Date | null;
  thumbnailKey: string | null;
  cardKey: string | null;
  zoomPreviewKey: string | null;
  isWatermarked: boolean;
  originalityApproved: boolean;
  viewCount: number;
  createdAt: Date;
  updatedAt: Date;
  artist: { fullName: string };
  artworkCategories: Array<{ category: MemoryCategory }>;
}

class InMemoryCatalogPrismaService {
  readonly categories: MemoryCategory[] = [];
  readonly artworks: MemoryArtwork[] = [];

  constructor() {
    const movRoot: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: null,
      name: 'Movements & Periods',
      slug: 'movements-periods',
      taxonomyAxis: PrismaTaxonomyAxis.MOVEMENT,
      description: null,
      sortOrder: 1,
    };
    const absExp: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: movRoot.categoryId,
      name: 'Abstract Expressionism',
      slug: 'abstract-expressionism',
      taxonomyAxis: PrismaTaxonomyAxis.MOVEMENT,
      description: null,
      sortOrder: 2,
    };
    const minimalism: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: movRoot.categoryId,
      name: 'Minimalism',
      slug: 'minimalism',
      taxonomyAxis: PrismaTaxonomyAxis.MOVEMENT,
      description: null,
      sortOrder: 3,
    };
    const painting: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: null,
      name: 'Painting',
      slug: 'painting',
      taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
      description: null,
      sortOrder: 4,
    };
    const oil: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: painting.categoryId,
      name: 'Oil on Canvas',
      slug: 'oil-on-canvas',
      taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
      description: null,
      sortOrder: 5,
    };
    const acrylic: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: painting.categoryId,
      name: 'Acrylic on Linen',
      slug: 'acrylic-on-linen',
      taxonomyAxis: PrismaTaxonomyAxis.MEDIUM,
      description: null,
      sortOrder: 6,
    };
    const seascape: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: null,
      name: 'Seascape & Maritime',
      slug: 'seascape-maritime',
      taxonomyAxis: PrismaTaxonomyAxis.SUBJECT,
      description: null,
      sortOrder: 7,
    };
    const geometric: MemoryCategory = {
      categoryId: randomUUID(),
      parentId: null,
      name: 'Geometric Abstraction',
      slug: 'geometric-abstraction',
      taxonomyAxis: PrismaTaxonomyAxis.SUBJECT,
      description: null,
      sortOrder: 8,
    };

    this.categories.push(movRoot, absExp, minimalism, painting, oil, acrylic, seascape, geometric);

    const artistId = randomUUID();
    this.artworks.push(
      {
        artworkId: randomUUID(),
        artistId,
        categoryId: oil.categoryId,
        title: 'Monsoon Horizon No. 4',
        slug: 'monsoon-horizon-no-4',
        description: 'Atmospheric coastal storm study with rich impasto brushwork.',
        medium: 'Oil',
        substrate: 'Belgian Linen',
        dimensionsCm: '120 x 90 cm',
        widthCm: '120.00',
        heightCm: '90.00',
        depthCm: '3.50',
        orientation: PrismaOrientation.LANDSCAPE,
        dominantColors: ['#1e3a8a'],
        yearCreated: 2026,
        editionInfo: 'Unique Original',
        provenance: 'Direct from Studio',
        tags: ['seascape', 'coastal', 'impasto'],
        pricingMode: PrismaPricingMode.FIXED,
        basePrice: '1000.00',
        reservePrice: null,
        minBidIncrement: null,
        currency: 'USD',
        status: PrismaArtworkStatus.AVAILABLE,
        auctionStartAt: null,
        auctionEndAt: null,
        thumbnailKey: null,
        cardKey: null,
        zoomPreviewKey: null,
        isWatermarked: true,
        originalityApproved: true,
        viewCount: 0,
        createdAt: new Date('2026-11-28T10:00:00Z'),
        updatedAt: new Date('2026-11-28T10:00:00Z'),
        artist: { fullName: 'Elena Vance' },
        artworkCategories: [{ category: absExp }, { category: oil }, { category: seascape }],
      },
      {
        artworkId: randomUUID(),
        artistId,
        categoryId: acrylic.categoryId,
        title: 'Ochre Equilibrium Study',
        slug: 'ochre-equilibrium-study',
        description: 'Minimalist architectural geometry in ochre and raw umber.',
        medium: 'Acrylic',
        substrate: 'Primed Linen Panel',
        dimensionsCm: '80 x 100 cm',
        widthCm: '80.00',
        heightCm: '100.00',
        depthCm: '2.50',
        orientation: PrismaOrientation.PORTRAIT,
        dominantColors: ['#b45309'],
        yearCreated: 2026,
        editionInfo: 'Unique Original',
        provenance: 'Direct from Studio',
        tags: ['minimalism', 'geometric', 'ochre'],
        pricingMode: PrismaPricingMode.VARIABLE,
        basePrice: '1600.00',
        reservePrice: '2000.00',
        minBidIncrement: '100.00',
        currency: 'USD',
        status: PrismaArtworkStatus.IN_AUCTION,
        auctionStartAt: new Date(),
        auctionEndAt: new Date(Date.now() + 86400_000),
        thumbnailKey: null,
        cardKey: null,
        zoomPreviewKey: null,
        isWatermarked: true,
        originalityApproved: true,
        viewCount: 0,
        createdAt: new Date('2026-11-29T10:00:00Z'),
        updatedAt: new Date('2026-11-29T10:00:00Z'),
        artist: { fullName: 'Arjun Mehta' },
        artworkCategories: [
          { category: minimalism },
          { category: acrylic },
          { category: geometric },
        ],
      },
    );
  }

  category = {
    findMany: async () => this.categories,
  };

  artwork = {
    findMany: async ({ where }: { where?: { status?: { in?: string[] } } } = {}) => {
      const allowed = new Set(where?.status?.in ?? []);
      return allowed.size > 0 ? this.artworks.filter((a) => allowed.has(a.status)) : this.artworks;
    },
    findUnique: async ({ where }: { where: { artworkId?: string; slug?: string } }) => {
      return (
        this.artworks.find(
          (a) =>
            (where.artworkId && a.artworkId === where.artworkId) ||
            (where.slug && a.slug === where.slug),
        ) ?? null
      );
    },
    update: async ({
      where,
      data,
    }: {
      where: { artworkId: string };
      data: { status?: PrismaArtworkStatus; viewCount?: { increment: number } };
    }) => {
      const art = this.artworks.find((a) => a.artworkId === where.artworkId);
      if (!art) throw new Error('Artwork not found');
      if (data.status) art.status = data.status;
      if (data.viewCount?.increment) art.viewCount += data.viewCount.increment;
      return art;
    },
  };
}

describe('Scientific Categorization & Multi-Faceted Catalog Search', () => {
  let app: INestApplication;
  let prismaMock: InMemoryCatalogPrismaService;

  before(async () => {
    prismaMock = new InMemoryCatalogPrismaService();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-catalog-search',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-catalog-search',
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
  });

  after(async () => {
    await app.close();
  });

  it('filters across multi-axial taxonomy, color palette, dimensions, price, and pricing mode', async () => {
    const res = await request(app.getHttpServer())
      .get(
        '/api/artworks?movement=abstract-expressionism&mediumCategory=painting&subject=seascape-maritime&color=cobalt&orientation=LANDSCAPE&minWidthCm=100&maxPrice=1200&pricingMode=FIXED',
      )
      .expect(200);

    assert.equal(res.body.total, 1);
    assert.equal(res.body.items[0].slug, 'monsoon-horizon-no-4');
    assert.ok(res.body.processingTimeMs < 1000, 'Search must execute sub-second');
    assert.equal(res.body.breadcrumbs.length, 2);
    assert.equal(res.body.breadcrumbs[0].slug, 'movements-periods');
    assert.equal(res.body.breadcrumbs[1].slug, 'abstract-expressionism');
  });

  it('returns accurate results for typo-tolerant full-text queries', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/artworks?q=Monsoon%20Horzon%20Elna')
      .expect(200);

    assert.equal(res.body.total, 1);
    assert.equal(res.body.items[0].title, 'Monsoon Horizon No. 4');
    assert.ok(res.body.processingTimeMs < 1000);
  });

  it('excludes sold artworks from active catalog search results', async () => {
    const firstId = prismaMock.artworks[0]!.artworkId;
    prismaMock.artworks[0]!.status = PrismaArtworkStatus.SOLD;

    const res = await request(app.getHttpServer()).get('/api/artworks').expect(200);
    assert.equal(res.body.total, 1);
    assert.equal(res.body.items[0].slug, 'ochre-equilibrium-study');
    assert.notEqual(res.body.items[0].artworkId, firstId);
  });

  it('retrieves artwork details by slug and increments viewCount', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/artworks/ochre-equilibrium-study')
      .expect(200);

    assert.equal(res.body.title, 'Ochre Equilibrium Study');
    assert.equal(res.body.pricingMode, 'VARIABLE');
    assert.equal(prismaMock.artworks[1]!.viewCount, 1);
  });
});
