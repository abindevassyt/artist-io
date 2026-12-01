import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { KycStatus as PrismaKycStatus, User, UserRole as PrismaUserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import type { AuthenticatedUser, AuthResponse, AuthTokenPayload } from '@art-gallery/shared';
import { KycStatus, UserRole } from '@art-gallery/shared';
import { PrismaService } from '../prisma/prisma.service';
import { parseDurationToSeconds, resolveJwtSecret } from './auth.constants';
import {
  LoginDto,
  RegisterArtistDto,
  RegisterCustomerDto,
  UpdateArtistOnboardingDto,
} from './dto/auth.dto';

export interface IssuedSession {
  authResponse: AuthResponse;
  refreshToken: string;
  refreshTtlSeconds: number;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JwtService) private readonly jwtService: JwtService,
    @Inject(ConfigService) private readonly configService: ConfigService,
  ) {}

  async registerCustomer(dto: RegisterCustomerDto): Promise<IssuedSession> {
    const email = dto.email.trim().toLowerCase();
    await this.ensureEmailAvailable(email);

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName.trim(),
        role: PrismaUserRole.CUSTOMER,
        kycStatus: PrismaKycStatus.APPROVED,
      },
    });

    return this.issueSession(user);
  }

  async registerArtist(dto: RegisterArtistDto): Promise<IssuedSession> {
    const email = dto.email.trim().toLowerCase();
    await this.ensureEmailAvailable(email);

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName.trim(),
        role: PrismaUserRole.ARTIST,
        // Artist payout KYC always defaults to PENDING until an ADMIN approves it.
        kycStatus: PrismaKycStatus.PENDING,
        artistBio: dto.artistBio.trim(),
        portfolioUrls: dto.portfolioUrls.map((url) => url.trim()),
        payoutAccountId: dto.payoutAccountId?.trim() || null,
      },
    });

    return this.issueSession(user);
  }

  async login(dto: LoginDto): Promise<IssuedSession> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordValid = await argon2.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return this.issueSession(user);
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedSession> {
    if (!refreshToken) {
      throw new UnauthorizedException('Missing refresh token cookie.');
    }

    let payload: AuthTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AuthTokenPayload>(refreshToken, {
        secret: resolveJwtSecret(this.configService, 'JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token.');
    }

    if (payload.tokenType !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException('Invalid refresh token type.');
    }

    const user = await this.prisma.user.findUnique({
      where: { userId: payload.sub },
    });

    if (!user || !user.refreshTokenHash) {
      throw new UnauthorizedException('Session has been revoked.');
    }

    const matchesStored = await argon2.verify(user.refreshTokenHash, refreshToken);
    if (!matchesStored) {
      // Revoke stored refresh token if a rotated or forged token was presented.
      await this.prisma.user.update({
        where: { userId: user.userId },
        data: { refreshTokenHash: null },
      });
      throw new UnauthorizedException('Refresh token reuse detected; please sign in again.');
    }

    return this.issueSession(user);
  }

  async logout(userId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { userId },
      data: { refreshTokenHash: null },
    });
  }

  async getProfile(userId: string): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { userId },
    });

    if (!user) {
      throw new UnauthorizedException('User account not found.');
    }

    return this.toAuthenticatedUser(user);
  }

  async updateArtistOnboarding(
    userId: string,
    dto: UpdateArtistOnboardingDto,
  ): Promise<AuthenticatedUser> {
    const existing = await this.prisma.user.findUnique({
      where: { userId },
    });

    if (!existing) {
      throw new UnauthorizedException('User account not found.');
    }

    const nextKycStatus =
      existing.kycStatus === PrismaKycStatus.REJECTED
        ? PrismaKycStatus.PENDING
        : existing.kycStatus;

    const updated = await this.prisma.user.update({
      where: { userId },
      data: {
        artistBio: dto.artistBio !== undefined ? dto.artistBio.trim() : existing.artistBio,
        portfolioUrls:
          dto.portfolioUrls !== undefined
            ? dto.portfolioUrls.map((url) => url.trim())
            : existing.portfolioUrls,
        payoutAccountId:
          dto.payoutAccountId !== undefined
            ? dto.payoutAccountId.trim() || null
            : existing.payoutAccountId,
        kycStatus: nextKycStatus,
      },
    });

    return this.toAuthenticatedUser(updated);
  }

  buildGoogleAuthorizationUrl(): { url: string; state: string } {
    const { clientId, callbackUrl } = this.getGoogleOAuthConfig();
    const state = randomBytes(24).toString('hex');

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state,
    };
  }

  async exchangeGoogleCode(
    code: string | undefined,
    state: string | undefined,
    expectedState: string | undefined,
  ): Promise<IssuedSession> {
    if (!code) {
      throw new BadRequestException('Missing OAuth authorization code.');
    }
    if (!state || !expectedState || state !== expectedState) {
      throw new UnauthorizedException('Invalid OAuth state parameter.');
    }

    const { clientId, clientSecret, callbackUrl } = this.getGoogleOAuthConfig();

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenResponse.ok) {
      throw new UnauthorizedException('Failed to exchange Google OAuth authorization code.');
    }

    const tokenJson = (await tokenResponse.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new UnauthorizedException('Google OAuth response did not include an access token.');
    }

    const profileResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });

    if (!profileResponse.ok) {
      throw new UnauthorizedException('Failed to fetch Google user profile.');
    }

    const profile = (await profileResponse.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email || !profile.email_verified) {
      throw new UnauthorizedException('Google account must have a verified email address.');
    }

    const email = profile.email.trim().toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          fullName: profile.name?.trim() || email.split('@')[0] || 'Collector',
          avatarUrl: profile.picture ?? null,
          role: PrismaUserRole.CUSTOMER,
          kycStatus: PrismaKycStatus.APPROVED,
          oauthProvider: 'google',
          oauthProviderId: profile.sub,
        },
      });
    } else if (!user.oauthProviderId) {
      user = await this.prisma.user.update({
        where: { userId: user.userId },
        data: {
          oauthProvider: 'google',
          oauthProviderId: profile.sub,
          avatarUrl: user.avatarUrl ?? profile.picture ?? null,
        },
      });
    }

    return this.issueSession(user);
  }

  private getGoogleOAuthConfig(): {
    clientId: string;
    clientSecret: string;
    callbackUrl: string;
  } {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET');
    const callbackUrl =
      this.configService.get<string>('GOOGLE_CALLBACK_URL') ??
      'http://localhost:4000/api/auth/oauth/google/callback';

    if (
      !clientId ||
      !clientSecret ||
      clientId.startsWith('your_') ||
      clientSecret.startsWith('your_')
    ) {
      throw new NotImplementedException(
        'Google OAuth 2.0 is not configured; set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
      );
    }

    return { clientId, clientSecret, callbackUrl };
  }

  private async ensureEmailAvailable(email: string): Promise<void> {
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { userId: true },
    });

    if (existing) {
      throw new ConflictException('An account with this email address already exists.');
    }
  }

  private async issueSession(user: User): Promise<IssuedSession> {
    const accessTtlSeconds = parseDurationToSeconds(
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN'),
      900,
    );
    const refreshTtlSeconds = parseDurationToSeconds(
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN'),
      7 * 86400,
    );

    const basePayload = {
      sub: user.userId,
      email: user.email,
      role: user.role as UserRole,
      kycStatus: user.kycStatus as KycStatus,
    };

    const accessToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'access', jti: randomUUID() } satisfies AuthTokenPayload,
      {
        secret: resolveJwtSecret(this.configService, 'JWT_ACCESS_SECRET'),
        expiresIn: accessTtlSeconds,
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      { ...basePayload, tokenType: 'refresh', jti: randomUUID() } satisfies AuthTokenPayload,
      {
        secret: resolveJwtSecret(this.configService, 'JWT_REFRESH_SECRET'),
        expiresIn: refreshTtlSeconds,
      },
    );

    const refreshTokenHash = await argon2.hash(refreshToken, { type: argon2.argon2id });
    await this.prisma.user.update({
      where: { userId: user.userId },
      data: { refreshTokenHash },
    });

    return {
      authResponse: {
        accessToken,
        expiresInSeconds: accessTtlSeconds,
        user: this.toAuthenticatedUser(user),
      },
      refreshToken,
      refreshTtlSeconds,
    };
  }

  toAuthenticatedUser(user: User): AuthenticatedUser {
    return {
      userId: user.userId,
      email: user.email,
      fullName: user.fullName,
      role: user.role as UserRole,
      kycStatus: user.kycStatus as KycStatus,
      payoutAccountId: user.payoutAccountId,
      artistBio: user.artistBio,
      portfolioUrls: user.portfolioUrls,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
