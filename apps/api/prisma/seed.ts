import {
  ArtworkOrientation,
  ArtworkStatus,
  GalleryVisibility,
  KycStatus,
  PricingMode,
  PrismaClient,
  TaxonomyAxis,
  UserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

interface CategorySeedNode {
  name: string;
  slug: string;
  taxonomyAxis: TaxonomyAxis;
  description: string;
  sortOrder: number;
  commissionRatePercent?: string;
  children?: Omit<CategorySeedNode, 'taxonomyAxis'>[];
}

const SCIENTIFIC_CATEGORY_TREE: CategorySeedNode[] = [
  {
    name: 'Movements & Periods',
    slug: 'movements-periods',
    taxonomyAxis: TaxonomyAxis.MOVEMENT,
    description: 'Historical and contemporary art historical movements.',
    sortOrder: 1,
    children: [
      {
        name: 'Contemporary & Post-War',
        slug: 'contemporary-post-war',
        description: 'Post-1945 experimental and contemporary visual practices.',
        sortOrder: 10,
        children: [
          {
            name: 'Abstract Expressionism',
            slug: 'abstract-expressionism',
            description: 'Gestural brushwork, chromatic intensity, and spontaneous abstraction.',
            sortOrder: 11,
          },
          {
            name: 'Minimalism',
            slug: 'minimalism',
            description: 'Geometric reduction, disciplined materiality, and spatial clarity.',
            sortOrder: 12,
          },
          {
            name: 'Neo-Expressionism',
            slug: 'neo-expressionism',
            description: 'Raw figurative energy and vivid impasto narratives.',
            sortOrder: 13,
          },
        ],
      },
      {
        name: 'Modernism',
        slug: 'modernism',
        description: 'Late 19th- to mid-20th-century avant-garde movements.',
        sortOrder: 20,
        children: [
          {
            name: 'Impressionism',
            slug: 'impressionism',
            description: 'Transient natural light, plein-air observation, and broken color.',
            sortOrder: 21,
          },
          {
            name: 'Cubism',
            slug: 'cubism',
            description: 'Fragmented perspectives and geometric plane reconstruction.',
            sortOrder: 22,
          },
          {
            name: 'Surrealism',
            slug: 'surrealism',
            description: 'Dreamlike juxtapositions and subconscious visual symbolism.',
            sortOrder: 23,
          },
        ],
      },
      {
        name: 'Classical & Traditional',
        slug: 'classical-traditional',
        description: 'Academic realism, chiaroscuro, and heritage studio traditions.',
        sortOrder: 30,
        children: [
          {
            name: 'Contemporary Realism',
            slug: 'contemporary-realism',
            description: 'Observational fidelity grounded in modern subjects.',
            sortOrder: 31,
          },
          {
            name: 'Baroque & Chiaroscuro',
            slug: 'baroque-chiaroscuro',
            description: 'Dramatic tonal contrast and classical compositional depth.',
            sortOrder: 32,
          },
        ],
      },
    ],
  },
  {
    name: 'Mediums & Techniques',
    slug: 'mediums-techniques',
    taxonomyAxis: TaxonomyAxis.MEDIUM,
    description: 'Physical materials, binders, and fabrication techniques.',
    sortOrder: 2,
    children: [
      {
        name: 'Painting',
        slug: 'painting',
        description: 'Pigment-based works on stretched canvas, linen, or panel.',
        sortOrder: 10,
        children: [
          {
            name: 'Oil on Canvas',
            slug: 'oil-on-canvas',
            description: 'Traditional linseed/walnut oil pigments on primed canvas.',
            sortOrder: 11,
          },
          {
            name: 'Acrylic on Linen',
            slug: 'acrylic-on-linen',
            description: 'Archival polymer pigments layered on Belgian linen.',
            sortOrder: 12,
          },
          {
            name: 'Watercolor on Paper',
            slug: 'watercolor-on-paper',
            description: 'Transparent mineral washes on 100% cotton rag paper.',
            sortOrder: 13,
          },
        ],
      },
      {
        name: 'Works on Paper & Printmaking',
        slug: 'works-on-paper-printmaking',
        description: 'Limited editions, drawings, and hand-pulled intaglio or lithographs.',
        sortOrder: 20,
        children: [
          {
            name: 'Archival Lithograph',
            slug: 'archival-lithograph',
            description: 'Signed and numbered stone or plate lithographic editions.',
            sortOrder: 21,
          },
          {
            name: 'Charcoal & Graphite',
            slug: 'charcoal-graphite',
            description: 'Monochromatic tonal studies on archival paper.',
            sortOrder: 22,
          },
          {
            name: 'Etching & Intaglio',
            slug: 'etching-intaglio',
            description: 'Copper-plate acid-etched impressions on rag paper.',
            sortOrder: 23,
          },
        ],
      },
      {
        name: 'Sculpture & Mixed Media',
        slug: 'sculpture-mixed-media',
        description: 'Three-dimensional forms and multi-material studio assemblages.',
        sortOrder: 30,
        commissionRatePercent: '18.00',
        children: [
          {
            name: 'Cast Bronze',
            slug: 'cast-bronze',
            description: 'Lost-wax foundry bronze editions with custom patina.',
            sortOrder: 31,
          },
          {
            name: 'Ceramic & Stoneware',
            slug: 'ceramic-stoneware',
            description: 'Kiln-fired sculptural vessels and glazed stoneware.',
            sortOrder: 32,
          },
          {
            name: 'Mixed Media Assemblage',
            slug: 'mixed-media-assemblage',
            description: 'Layered pigment, textile, timber, and found archival elements.',
            sortOrder: 33,
          },
        ],
      },
    ],
  },
  {
    name: 'Subject Matter',
    slug: 'subject-matter',
    taxonomyAxis: TaxonomyAxis.SUBJECT,
    description: 'Thematic classification of visual subjects and motifs.',
    sortOrder: 3,
    children: [
      {
        name: 'Nature & Environment',
        slug: 'nature-environment',
        description: 'Topographical, atmospheric, and ecological imagery.',
        sortOrder: 10,
        children: [
          {
            name: 'Landscape & Atmospheric',
            slug: 'landscape-atmospheric',
            description: 'Mountains, horizons, and atmospheric light studies.',
            sortOrder: 11,
          },
          {
            name: 'Botanical Studies',
            slug: 'botanical-studies',
            description: 'Flora, foliage, and natural history compositions.',
            sortOrder: 12,
          },
          {
            name: 'Seascape & Maritime',
            slug: 'seascape-maritime',
            description: 'Coastal horizons, tides, and pelagic light.',
            sortOrder: 13,
          },
        ],
      },
      {
        name: 'Human & Figurative',
        slug: 'human-figurative',
        description: 'Portraiture, anatomy, and human narrative.',
        sortOrder: 20,
        children: [
          {
            name: 'Portraiture',
            slug: 'portraiture',
            description: 'Psychological and expressive studies of the human face and figure.',
            sortOrder: 21,
          },
          {
            name: 'Figurative Narrative',
            slug: 'figurative-narrative',
            description: 'Multi-figure compositions exploring cultural and human stories.',
            sortOrder: 22,
          },
        ],
      },
      {
        name: 'Non-Representational & Spatial',
        slug: 'non-representational-spatial',
        description: 'Pure form, geometry, and architectural space.',
        sortOrder: 30,
        children: [
          {
            name: 'Geometric Abstraction',
            slug: 'geometric-abstraction',
            description: 'Structured spatial planes, symmetry, and color theory.',
            sortOrder: 31,
          },
          {
            name: 'Architectural & Urban',
            slug: 'architectural-urban',
            description: 'Built environments, brutalist geometry, and cityscapes.',
            sortOrder: 32,
          },
        ],
      },
    ],
  },
];

async function upsertCategoryTree(
  nodes: Omit<CategorySeedNode, 'taxonomyAxis'>[],
  taxonomyAxis: TaxonomyAxis,
  parentId: string | null = null,
): Promise<Map<string, string>> {
  const slugToId = new Map<string, string>();

  for (const node of nodes) {
    const category = await prisma.category.upsert({
      where: { slug: node.slug },
      update: {
        name: node.name,
        parentId,
        taxonomyAxis,
        description: node.description,
        sortOrder: node.sortOrder,
        commissionRatePercent: node.commissionRatePercent ?? null,
      },
      create: {
        name: node.name,
        slug: node.slug,
        parentId,
        taxonomyAxis,
        description: node.description,
        sortOrder: node.sortOrder,
        commissionRatePercent: node.commissionRatePercent ?? null,
      },
    });

    slugToId.set(category.slug, category.categoryId);

    if (node.children && node.children.length > 0) {
      const childMap = await upsertCategoryTree(node.children, taxonomyAxis, category.categoryId);
      for (const [slug, id] of childMap.entries()) {
        slugToId.set(slug, id);
      }
    }
  }

  return slugToId;
}

async function seedPlatformSettings(adminUserId: string): Promise<void> {
  const settings = [
    {
      key: 'default_platform_commission_percent',
      value: '15.00',
      description: 'Default site running-fund commission deducted from each completed sale.',
    },
    {
      key: 'estimated_gateway_fee_percent',
      value: '3.00',
      description: 'Reference payment gateway processing cost percentage.',
    },
    {
      key: 'checkout_lock_ttl_seconds',
      value: '900',
      description: '15-minute atomic inventory reservation duration during fixed-price checkout.',
    },
    {
      key: 'auction_anti_sniping_seconds',
      value: '120',
      description: '2-minute auction extension when a bid arrives near auction close.',
    },
  ];

  for (const setting of settings) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: {
        value: setting.value,
        description: setting.description,
        updatedBy: adminUserId,
      },
      create: {
        key: setting.key,
        value: setting.value,
        description: setting.description,
        updatedBy: adminUserId,
      },
    });
  }
}

async function main(): Promise<void> {
  const devSeedPassword = process.env.SEED_DEFAULT_PASSWORD ?? 'ArtGalleryDev!2026';
  const passwordHash = await argon2.hash(devSeedPassword, {
    type: argon2.argon2id,
  });

  // 1. Seed full multi-axial scientific category tree
  const categoryIdsBySlug = new Map<string, string>();
  for (const root of SCIENTIFIC_CATEGORY_TREE) {
    const map = await upsertCategoryTree([root], root.taxonomyAxis, null);
    for (const [slug, id] of map.entries()) {
      categoryIdsBySlug.set(slug, id);
    }
  }

  // 2. Seed sample Admin, Artists, and Customers
  const admin = await prisma.user.upsert({
    where: { email: 'admin@atelierledger.art' },
    update: {
      role: UserRole.ADMIN,
      fullName: 'Curator Admin',
      kycStatus: KycStatus.APPROVED,
    },
    create: {
      email: 'admin@atelierledger.art',
      passwordHash,
      role: UserRole.ADMIN,
      fullName: 'Curator Admin',
      kycStatus: KycStatus.APPROVED,
    },
  });

  const approvedArtist = await prisma.user.upsert({
    where: { email: 'elena.vance@atelierledger.art' },
    update: {
      role: UserRole.ARTIST,
      fullName: 'Elena Vance',
      kycStatus: KycStatus.APPROVED,
      payoutAccountId: 'acct_demo_elena_vance',
      artistBio:
        'Contemporary atmospheric oil painter exploring coastal horizons and mineral pigment textures.',
      portfolioUrls: ['https://elenavance.example.com', 'https://instagram.com/elenavanceart'],
    },
    create: {
      email: 'elena.vance@atelierledger.art',
      passwordHash,
      role: UserRole.ARTIST,
      fullName: 'Elena Vance',
      kycStatus: KycStatus.APPROVED,
      payoutAccountId: 'acct_demo_elena_vance',
      artistBio:
        'Contemporary atmospheric oil painter exploring coastal horizons and mineral pigment textures.',
      portfolioUrls: ['https://elenavance.example.com', 'https://instagram.com/elenavanceart'],
    },
  });

  await prisma.user.upsert({
    where: { email: 'arjun.mehta@atelierledger.art' },
    update: {
      role: UserRole.ARTIST,
      fullName: 'Arjun Mehta',
      kycStatus: KycStatus.PENDING,
      artistBio: 'Minimalist geometric printmaker and bronze sculptor based in Bengaluru.',
      portfolioUrls: ['https://arjunmehta.example.com'],
    },
    create: {
      email: 'arjun.mehta@atelierledger.art',
      passwordHash,
      role: UserRole.ARTIST,
      fullName: 'Arjun Mehta',
      kycStatus: KycStatus.PENDING,
      artistBio: 'Minimalist geometric printmaker and bronze sculptor based in Bengaluru.',
      portfolioUrls: ['https://arjunmehta.example.com'],
    },
  });

  const collector = await prisma.user.upsert({
    where: { email: 'claire.dubois@collector.art' },
    update: {
      role: UserRole.CUSTOMER,
      fullName: 'Claire Dubois',
      kycStatus: KycStatus.APPROVED,
    },
    create: {
      email: 'claire.dubois@collector.art',
      passwordHash,
      role: UserRole.CUSTOMER,
      fullName: 'Claire Dubois',
      kycStatus: KycStatus.APPROVED,
    },
  });

  await prisma.user.upsert({
    where: { email: 'rohan.kapoor@collector.art' },
    update: {
      role: UserRole.CUSTOMER,
      fullName: 'Rohan Kapoor',
      kycStatus: KycStatus.APPROVED,
    },
    create: {
      email: 'rohan.kapoor@collector.art',
      passwordHash,
      role: UserRole.CUSTOMER,
      fullName: 'Rohan Kapoor',
      kycStatus: KycStatus.APPROVED,
    },
  });

  // 3. Seed saved address for primary collector
  const existingAddress = await prisma.address.findFirst({
    where: { userId: collector.userId, label: 'Residence Gallery' },
  });
  if (!existingAddress) {
    await prisma.address.create({
      data: {
        userId: collector.userId,
        label: 'Residence Gallery',
        recipientName: 'Claire Dubois',
        line1: '420 Mercer Street, Apt 5B',
        city: 'New York',
        state: 'NY',
        postalCode: '10013',
        countryCode: 'US',
        phone: '+1-212-555-0147',
        isDefault: true,
      },
    });
  }

  // 4. Seed platform commission settings
  await seedPlatformSettings(admin.userId);

  // 5. Seed sample artworks + multi-axial tags + sample customer gallery
  const oilCategoryId = categoryIdsBySlug.get('oil-on-canvas');
  const abstractExpId = categoryIdsBySlug.get('abstract-expressionism');
  const seascapeId = categoryIdsBySlug.get('seascape-maritime');
  const minimalismId = categoryIdsBySlug.get('minimalism');
  const acrylicId = categoryIdsBySlug.get('acrylic-on-linen');
  const geometricId = categoryIdsBySlug.get('geometric-abstraction');

  if (oilCategoryId && abstractExpId && seascapeId && minimalismId && acrylicId && geometricId) {
    const artwork1 = await prisma.artwork.upsert({
      where: { slug: 'monsoon-horizon-no-4' },
      update: {},
      create: {
        artistId: approvedArtist.userId,
        categoryId: oilCategoryId,
        title: 'Monsoon Horizon No. 4',
        slug: 'monsoon-horizon-no-4',
        description:
          'Layered cold-pressed linseed oil and slate mineral pigment capturing storm light over coastal waters.',
        medium: 'Oil',
        substrate: 'Belgian Linen',
        dimensionsCm: '90 x 120 x 3.5 cm',
        widthCm: '120.00',
        heightCm: '90.00',
        depthCm: '3.50',
        orientation: ArtworkOrientation.LANDSCAPE,
        dominantColors: ['#1e3a5f', '#64748b', '#e2e8f0'],
        yearCreated: 2026,
        editionInfo: 'Unique Original',
        provenance: 'Direct from Artist Studio, Signed & Dated Verso',
        tags: ['seascape', 'atmospheric', 'oil-painting', 'coastal'],
        pricingMode: PricingMode.FIXED,
        basePrice: '1000.00',
        currency: 'USD',
        status: ArtworkStatus.AVAILABLE,
        isWatermarked: true,
        originalityApproved: true,
      },
    });

    const artwork2 = await prisma.artwork.upsert({
      where: { slug: 'ochre-equilibrium-study' },
      update: {},
      create: {
        artistId: approvedArtist.userId,
        categoryId: acrylicId,
        title: 'Ochre Equilibrium Study',
        slug: 'ochre-equilibrium-study',
        description:
          'Architectural geometric planes balanced in warm ochre, raw umber, and charcoal chalk.',
        medium: 'Acrylic & Mineral Chalk',
        substrate: 'Primed Linen Panel',
        dimensionsCm: '100 x 80 x 2.5 cm',
        widthCm: '80.00',
        heightCm: '100.00',
        depthCm: '2.50',
        orientation: ArtworkOrientation.PORTRAIT,
        dominantColors: ['#b45309', '#292524', '#f5f5f4'],
        yearCreated: 2026,
        editionInfo: 'Unique Original',
        provenance: 'Direct from Artist Studio, Certificate Included',
        tags: ['minimalism', 'geometric', 'ochre', 'contemporary'],
        pricingMode: PricingMode.VARIABLE,
        basePrice: '1400.00',
        reservePrice: '1850.00',
        minBidIncrement: '100.00',
        currency: 'USD',
        status: ArtworkStatus.IN_AUCTION,
        auctionStartAt: new Date(),
        auctionEndAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        isWatermarked: true,
        originalityApproved: true,
      },
    });

    const multiAxisAssignments = [
      { artworkId: artwork1.artworkId, categoryId: oilCategoryId },
      { artworkId: artwork1.artworkId, categoryId: abstractExpId },
      { artworkId: artwork1.artworkId, categoryId: seascapeId },
      { artworkId: artwork2.artworkId, categoryId: acrylicId },
      { artworkId: artwork2.artworkId, categoryId: minimalismId },
      { artworkId: artwork2.artworkId, categoryId: geometricId },
    ];

    for (const pair of multiAxisAssignments) {
      await prisma.artworkCategory.upsert({
        where: {
          artworkId_categoryId: {
            artworkId: pair.artworkId,
            categoryId: pair.categoryId,
          },
        },
        update: {},
        create: pair,
      });
    }

    const gallery = await prisma.customerGallery.upsert({
      where: { shareToken: 'claire-living-room-shortlist' },
      update: {},
      create: {
        customerId: collector.userId,
        galleryName: 'Living Room Studies',
        description: 'Shortlisted contemporary works for the Mercer Street study.',
        visibility: GalleryVisibility.SHARED,
        shareToken: 'claire-living-room-shortlist',
      },
    });

    await prisma.galleryItem.upsert({
      where: {
        galleryId_artworkId: {
          galleryId: gallery.galleryId,
          artworkId: artwork1.artworkId,
        },
      },
      update: {},
      create: {
        galleryId: gallery.galleryId,
        artworkId: artwork1.artworkId,
        sortOrder: 1,
        notes: 'Fits the north-facing limestone wall.',
      },
    });
  }

  const categoryCount = await prisma.category.count();
  const userCount = await prisma.user.count();
  const artworkCount = await prisma.artwork.count();
  console.log(
    `Seed complete: ${categoryCount} scientific categories, ${userCount} users, ${artworkCount} sample artworks.`,
  );
}

main()
  .catch((error) => {
    console.error('Database seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
