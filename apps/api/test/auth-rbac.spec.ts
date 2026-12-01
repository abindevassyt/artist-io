import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { KycStatus as PrismaKycStatus, UserRole as PrismaUserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthModule } from '../src/auth/auth.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

interface InMemoryUserRecord {
  userId: string;
  role: PrismaUserRole;
  email: string;
  passwordHash: string | null;
  fullName: string;
  avatarUrl: string | null;
  kycStatus: PrismaKycStatus;
  payoutAccountId: string | null;
  artistBio: string | null;
  portfolioUrls: string[];
  oauthProvider: string | null;
  oauthProviderId: string | null;
  refreshTokenHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

class InMemoryPrismaService {
  private readonly users = new Map<string, InMemoryUserRecord>();

  user = {
    findUnique: async ({
      where,
    }: {
      where: { userId?: string; email?: string };
    }): Promise<InMemoryUserRecord | null> => {
      if (where.userId) {
        return this.users.get(where.userId) ?? null;
      }
      if (where.email) {
        for (const record of this.users.values()) {
          if (record.email === where.email) return record;
        }
      }
      return null;
    },

    create: async ({
      data,
    }: {
      data: Partial<InMemoryUserRecord> & { email: string; fullName: string };
    }): Promise<InMemoryUserRecord> => {
      const now = new Date();
      const record: InMemoryUserRecord = {
        userId: randomUUID(),
        role: data.role ?? PrismaUserRole.CUSTOMER,
        email: data.email,
        passwordHash: data.passwordHash ?? null,
        fullName: data.fullName,
        avatarUrl: data.avatarUrl ?? null,
        kycStatus: data.kycStatus ?? PrismaKycStatus.PENDING,
        payoutAccountId: data.payoutAccountId ?? null,
        artistBio: data.artistBio ?? null,
        portfolioUrls: data.portfolioUrls ?? [],
        oauthProvider: data.oauthProvider ?? null,
        oauthProviderId: data.oauthProviderId ?? null,
        refreshTokenHash: data.refreshTokenHash ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.users.set(record.userId, record);
      return record;
    },

    update: async ({
      where,
      data,
    }: {
      where: { userId: string };
      data: Partial<InMemoryUserRecord>;
    }): Promise<InMemoryUserRecord> => {
      const existing = this.users.get(where.userId);
      if (!existing) throw new Error('User not found');
      const updated: InMemoryUserRecord = {
        ...existing,
        ...data,
        updatedAt: new Date(),
      };
      this.users.set(where.userId, updated);
      return updated;
    },

    updateMany: async ({
      where,
      data,
    }: {
      where: { userId?: string };
      data: Partial<InMemoryUserRecord>;
    }): Promise<{ count: number }> => {
      let count = 0;
      for (const [id, record] of this.users.entries()) {
        if (!where.userId || record.userId === where.userId) {
          this.users.set(id, { ...record, ...data, updatedAt: new Date() });
          count += 1;
        }
      }
      return { count };
    },
  };

  seedAdmin = async (email: string, password: string): Promise<void> => {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.user.create({
      data: {
        email,
        passwordHash,
        fullName: 'Platform Admin',
        role: PrismaUserRole.ADMIN,
        kycStatus: PrismaKycStatus.APPROVED,
      },
    });
  };
}

describe('Auth, JWT Cookies, Artist Onboarding & RBAC Guards', () => {
  let app: INestApplication;
  let memoryPrisma: InMemoryPrismaService;
  let customerToken = '';
  let artistToken = '';
  let adminToken = '';
  let artistRefreshCookie = '';

  before(async () => {
    memoryPrisma = new InMemoryPrismaService();
    await memoryPrisma.seedAdmin('admin@atelierledger.art', 'AdminPass!2026');

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'test-access-secret-for-auth-rbac-spec',
              JWT_REFRESH_SECRET: 'test-refresh-secret-for-auth-rbac-spec',
              JWT_ACCESS_EXPIRES_IN: '15m',
              JWT_REFRESH_EXPIRES_IN: '7d',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(memoryPrisma)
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

  it('registers a customer with Argon2, role-scoped JWT, and HttpOnly refresh cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register/customer')
      .send({
        fullName: 'Claire Dubois',
        email: 'claire@collector.art',
        password: 'CollectorPassword123!',
      })
      .expect(201);

    assert.equal(res.body.user.role, 'CUSTOMER');
    assert.equal(res.body.user.kycStatus, 'APPROVED');
    assert.ok(typeof res.body.accessToken === 'string' && res.body.accessToken.length > 20);
    assert.equal(res.body.user.passwordHash, undefined);

    const setCookieHeader = res.headers['set-cookie'];
    assert.ok(Array.isArray(setCookieHeader) && setCookieHeader.length > 0);
    assert.match(setCookieHeader[0] ?? '', /art_gallery_refresh_token=.*HttpOnly/);

    customerToken = res.body.accessToken as string;
  });

  it('registers an artist with onboarding metadata and defaults payout KYC status to PENDING', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Short Bio',
        email: 'bad@artist.art',
        password: 'ArtistPassword123!',
        artistBio: 'Too short',
        portfolioUrls: [],
      })
      .expect(400);

    const res = await request(app.getHttpServer())
      .post('/api/auth/register/artist')
      .send({
        fullName: 'Elena Vance',
        email: 'elena@studio.art',
        password: 'ArtistPassword123!',
        artistBio:
          'Contemporary atmospheric oil painter exploring coastal light and mineral pigments.',
        portfolioUrls: ['https://elenavance.example.com/portfolio'],
        payoutAccountId: 'acct_demo_elena',
      })
      .expect(201);

    assert.equal(res.body.user.role, 'ARTIST');
    assert.equal(res.body.user.kycStatus, 'PENDING');
    assert.deepEqual(res.body.user.portfolioUrls, ['https://elenavance.example.com/portfolio']);
    assert.equal(res.body.user.payoutAccountId, 'acct_demo_elena');

    const setCookieHeader = res.headers['set-cookie'];
    assert.ok(Array.isArray(setCookieHeader) && setCookieHeader.length > 0);
    artistRefreshCookie = (setCookieHeader[0] ?? '').split(';')[0] ?? '';
    artistToken = res.body.accessToken as string;
  });

  it('logs in admin and rejects wrong passwords with HTTP 401', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin@atelierledger.art',
        password: 'WrongPassword!',
      })
      .expect(401);

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin@atelierledger.art',
        password: 'AdminPass!2026',
      })
      .expect(200);

    assert.equal(res.body.user.role, 'ADMIN');
    adminToken = res.body.accessToken as string;
  });

  it('enforces strict RBAC across CUSTOMER, ARTIST, and ADMIN routes with HTTP 403', async () => {
    await request(app.getHttpServer())
      .get('/api/auth/scope/customer')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/auth/scope/artist')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/auth/scope/admin')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch('/api/auth/artist/onboarding')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ artistBio: 'Attempted unauthorized update by customer role.' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/auth/scope/artist')
      .set('Authorization', `Bearer ${artistToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/auth/scope/customer')
      .set('Authorization', `Bearer ${artistToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/auth/scope/admin')
      .set('Authorization', `Bearer ${artistToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/auth/scope/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/auth/scope/artist')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
  });

  it('allows ARTIST to update onboarding without self-approving KYC and rotates refresh cookies', async () => {
    const onboardingRes = await request(app.getHttpServer())
      .patch('/api/auth/artist/onboarding')
      .set('Authorization', `Bearer ${artistToken}`)
      .send({
        artistBio:
          'Updated studio practice focused on large-scale Belgian linen seascapes and mineral oils.',
        portfolioUrls: [
          'https://elenavance.example.com/portfolio',
          'https://elenavance.example.com/exhibitions',
        ],
      })
      .expect(200);

    assert.equal(onboardingRes.body.kycStatus, 'PENDING');
    assert.equal(onboardingRes.body.portfolioUrls.length, 2);

    const refreshRes = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', artistRefreshCookie)
      .expect(200);

    assert.equal(refreshRes.body.user.role, 'ARTIST');
    assert.ok(refreshRes.body.accessToken);

    // Reusing the previous refresh token must be rejected after rotation.
    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', artistRefreshCookie)
      .expect(401);
  });
});
