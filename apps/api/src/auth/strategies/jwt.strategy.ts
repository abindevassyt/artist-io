import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AuthenticatedUser, AuthTokenPayload } from '@art-gallery/shared';
import { KycStatus, UserRole } from '@art-gallery/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { resolveJwtSecret } from '../auth.constants';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(ConfigService) configService: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(configService, 'JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: AuthTokenPayload): Promise<AuthenticatedUser> {
    if (payload.tokenType !== 'access' || !payload.sub) {
      throw new UnauthorizedException('Invalid access token.');
    }

    const user = await this.prisma.user.findUnique({
      where: { userId: payload.sub },
    });

    if (!user) {
      throw new UnauthorizedException('Account no longer exists.');
    }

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
