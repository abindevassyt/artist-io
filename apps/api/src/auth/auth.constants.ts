import { ConfigService } from '@nestjs/config';

export const REFRESH_COOKIE_NAME = 'art_gallery_refresh_token';
export const ROLES_METADATA_KEY = 'roles';

export function parseDurationToSeconds(raw: string | undefined, fallbackSeconds: number): number {
  if (!raw) return fallbackSeconds;
  const trimmed = raw.trim();
  const numericOnly = Number(trimmed);
  if (Number.isFinite(numericOnly) && numericOnly > 0) {
    return Math.floor(numericOnly);
  }

  const match = /^(\d+)([smhd])$/i.exec(trimmed);
  if (!match) return fallbackSeconds;

  const value = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
  };

  return value * (multipliers[unit] ?? 1);
}

export function resolveJwtSecret(
  configService: ConfigService,
  envKey: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET',
): string {
  const configured = configService.get<string>(envKey);
  const nodeEnv = configService.get<string>('NODE_ENV') ?? 'development';

  if (configured && !configured.startsWith('change_me_')) {
    return configured;
  }

  if (nodeEnv === 'production') {
    throw new Error(`${envKey} must be configured with a strong secret in production.`);
  }

  return envKey === 'JWT_ACCESS_SECRET'
    ? 'local-dev-only-jwt-access-secret-not-for-prod'
    : 'local-dev-only-jwt-refresh-secret-not-for-prod';
}
