import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser, AuthResponse } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import type { Request, Response } from 'express';
import { REFRESH_COOKIE_NAME } from './auth.constants';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Roles } from './decorators/roles.decorator';
import {
  LoginDto,
  RegisterArtistDto,
  RegisterCustomerDto,
  UpdateArtistOnboardingDto,
} from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

const OAUTH_STATE_COOKIE = 'art_gallery_oauth_state';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ConfigService) private readonly configService: ConfigService,
  ) {}

  @Post('register/customer')
  async registerCustomer(
    @Body() dto: RegisterCustomerDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const session = await this.authService.registerCustomer(dto);
    this.setRefreshCookie(res, session.refreshToken, session.refreshTtlSeconds);
    return session.authResponse;
  }

  @Post('register/artist')
  async registerArtist(
    @Body() dto: RegisterArtistDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const session = await this.authService.registerArtist(dto);
    this.setRefreshCookie(res, session.refreshToken, session.refreshTtlSeconds);
    return session.authResponse;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const session = await this.authService.login(dto);
    this.setRefreshCookie(res, session.refreshToken, session.refreshTtlSeconds);
    return session.authResponse;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    const refreshToken = cookies?.[REFRESH_COOKIE_NAME];
    const session = await this.authService.refresh(refreshToken);
    this.setRefreshCookie(res, session.refreshToken, session.refreshTtlSeconds);
    return session.authResponse;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    await this.authService.logout(user.userId);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    return { message: 'Signed out cleanly.' };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: AuthenticatedUser): Promise<AuthenticatedUser> {
    return this.authService.getProfile(user.userId);
  }

  @Patch('artist/onboarding')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async updateArtistOnboarding(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateArtistOnboardingDto,
  ): Promise<AuthenticatedUser> {
    return this.authService.updateArtistOnboarding(user.userId, dto);
  }

  @Get('scope/artist')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  getArtistScope(@CurrentUser() user: AuthenticatedUser): {
    scope: UserRole;
    userId: string;
    kycStatus: string;
  } {
    return { scope: UserRole.ARTIST, userId: user.userId, kycStatus: user.kycStatus };
  }

  @Get('scope/customer')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CUSTOMER)
  getCustomerScope(@CurrentUser() user: AuthenticatedUser): {
    scope: UserRole;
    userId: string;
  } {
    return { scope: UserRole.CUSTOMER, userId: user.userId };
  }

  @Get('scope/admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  getAdminScope(@CurrentUser() user: AuthenticatedUser): {
    scope: UserRole;
    userId: string;
  } {
    return { scope: UserRole.ADMIN, userId: user.userId };
  }

  @Get('oauth/google')
  redirectToGoogle(@Res() res: Response): void {
    const { url, state } = this.authService.buildGoogleAuthorizationUrl();
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';

    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/api/auth/oauth',
      maxAge: 10 * 60 * 1000,
    });
    res.redirect(url);
  }

  @Get('oauth/google/callback')
  async handleGoogleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookies = req.cookies as Record<string, string | undefined> | undefined;
    const expectedState = cookies?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/auth/oauth' });

    const session = await this.authService.exchangeGoogleCode(code, state, expectedState);
    this.setRefreshCookie(res, session.refreshToken, session.refreshTtlSeconds);

    const webOrigin =
      this.configService.get<string>('CORS_ORIGIN')?.split(',')[0]?.trim() ??
      'http://localhost:3000';
    res.redirect(`${webOrigin}/account?oauth=google`);
  }

  private setRefreshCookie(res: Response, token: string, ttlSeconds: number): void {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/api/auth',
      maxAge: ttlSeconds * 1000,
    });
  }
}
