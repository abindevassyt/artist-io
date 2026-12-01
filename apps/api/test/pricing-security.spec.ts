import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Body, Controller, Get, INestApplication, Post } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { IsString } from 'class-validator';
import request from 'supertest';
import {
  computeCommissionSplit,
  computeFramingCratingFee,
  estimateFineArtShipping,
} from '../src/commerce/pricing-math.util';
import { configureAppSecurity } from '../src/common/security.setup';

class EchoDto {
  @IsString()
  bio!: string;
}

@Controller('security-probe')
class SecurityProbeController {
  @Get('ping')
  ping() {
    return { ok: true };
  }

  @Post('echo')
  echo(@Body() dto: EchoDto) {
    return { bio: dto.bio };
  }
}

describe('Prompt 12 — Pricing Math Unit Tests & Security Hardening', () => {
  let app: INestApplication;

  before(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ CORS_ORIGIN: 'http://localhost:3000' })],
        }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
      ],
      controllers: [SecurityProbeController],
      providers: [
        {
          provide: APP_GUARD,
          useClass: ThrottlerGuard,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureAppSecurity(app, app.get(ConfigService));
    await app.init();
  });

  after(async () => {
    await app.close();
  });

  it('computes exact cent-accurate commission splits, framing/crating fees, and multi-artist shipping', () => {
    const split = computeCommissionSplit(1250, 15, 37.5);
    assert.equal(split.grossAmount, 1250);
    assert.equal(split.platformFee, 187.5);
    assert.equal(split.gatewayFee, 37.5);
    assert.equal(split.artistNet, 1025);

    // Minimum framing ($75) + crating ($110) floors
    const smallAddons = computeFramingCratingFee(30, 40, true, true);
    assert.equal(smallAddons, 185);

    // Multi-artist domestic vs international shipping
    const domestic = estimateFineArtShipping(
      [
        { artistId: 'a1', unitPrice: 1000, widthCm: 60, heightCm: 80 },
        { artistId: 'a2', unitPrice: 1000, widthCm: 60, heightCm: 80 },
      ],
      'US',
    );
    assert.equal(domestic.multiArtistHandlingFee, 35);
    assert.equal(domestic.transitInsuranceFee, 16); // 0.8% of 2000 = 16
    assert.ok(domestic.totalShippingAmount > domestic.carrierRate);

    const intl = estimateFineArtShipping(
      [{ artistId: 'a1', unitPrice: 500, widthCm: 60, heightCm: 80 }],
      'FR',
    );
    assert.equal(intl.transitInsuranceFee, 15); // $15 floor (0.8% of 500 = 4)
    assert.match(intl.estimatedTransitDays, /Air Freight/);
  });

  it('enforces Helmet security headers, strict CORS allowlist, and XSS payload sanitization', async () => {
    const allowedRes = await request(app.getHttpServer())
      .get('/api/security-probe/ping')
      .set('Origin', 'http://localhost:3000');

    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(allowedRes.headers['content-security-policy']);
    assert.equal(allowedRes.headers['access-control-allow-origin'], 'http://localhost:3000');

    // Disallowed CORS origin rejected
    const blockedCors = await request(app.getHttpServer())
      .get('/api/security-probe/ping')
      .set('Origin', 'https://evil-attacker.example');
    assert.equal(blockedCors.status, 500);
    assert.equal(blockedCors.headers['access-control-allow-origin'], undefined);

    // XSS sanitization strips <script>, javascript:, and inline event handlers
    const xssRes = await request(app.getHttpServer()).post('/api/security-probe/echo').send({
      bio: 'Painter <script>alert(1)</script> with <img src="x" onerror="steal()"> javascript:void(0)',
    });
    assert.equal(xssRes.status, 201);
    const sanitized = (xssRes.body as { bio: string }).bio;
    assert.ok(!sanitized.includes('<script>'));
    assert.ok(!sanitized.includes('onerror='));
    assert.ok(!sanitized.includes('javascript:'));
  });

  it('enforces global Throttler rate limiting with HTTP 429', async () => {
    // Remaining requests within window (5 limit total, 3 used above -> 2 more allowed, 6th returns 429)
    let got429 = false;
    for (let i = 0; i < 5; i++) {
      const res = await request(app.getHttpServer()).get('/api/security-probe/ping');
      if (res.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected HTTP 429 Too Many Requests when rate limit exceeded');
  });
});
