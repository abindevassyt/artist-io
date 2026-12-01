import { KycStatus, UserRole } from './enums';

export interface AuthenticatedUser {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  kycStatus: KycStatus;
  payoutAccountId: string | null;
  artistBio: string | null;
  portfolioUrls: string[];
  avatarUrl: string | null;
  createdAt: string;
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  kycStatus: KycStatus;
  tokenType: 'access' | 'refresh';
  jti?: string;
}

export interface AuthResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: AuthenticatedUser;
}

export interface RegisterCustomerInput {
  email: string;
  password: string;
  fullName: string;
}

export interface RegisterArtistInput {
  email: string;
  password: string;
  fullName: string;
  artistBio: string;
  portfolioUrls: string[];
  payoutAccountId?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface UpdateArtistOnboardingInput {
  artistBio?: string;
  portfolioUrls?: string[];
  payoutAccountId?: string;
}
