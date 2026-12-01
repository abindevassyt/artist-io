import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {
  ArtistDashboardResponse,
  ArtworkResponse,
  AuthenticatedUser,
  CatalogSearchResponse,
} from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SearchService } from '../search/search.service';
import { ArtworksService } from './artworks.service';
import { CreateArtworkDto } from './dto/create-artwork.dto';
import { SearchCatalogDto } from './dto/search-catalog.dto';
import { UpdateArtworkDto } from './dto/update-artwork.dto';

@Controller('artworks')
export class ArtworksController {
  constructor(
    @Inject(ArtworksService) private readonly artworksService: ArtworksService,
    @Inject(SearchService) private readonly searchService: SearchService,
  ) {}

  @Get()
  async searchCatalog(@Query() query: SearchCatalogDto): Promise<CatalogSearchResponse> {
    return this.searchService.searchCatalog(query);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 50 * 1024 * 1024, // 50 MB lossless upload ceiling
      },
    }),
  )
  async createArtwork(
    @CurrentUser() artist: AuthenticatedUser,
    @Body() dto: CreateArtworkDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ArtworkResponse> {
    return this.artworksService.createArtwork(artist, dto, file);
  }

  @Get('mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async listMyArtworks(@CurrentUser() artist: AuthenticatedUser): Promise<ArtworkResponse[]> {
    return this.artworksService.listArtistArtworks(artist.userId);
  }

  @Get('dashboard/summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST)
  async getArtistDashboard(
    @CurrentUser() artist: AuthenticatedUser,
  ): Promise<ArtistDashboardResponse> {
    return this.artworksService.getArtistDashboard(artist.userId);
  }

  @Patch(':artworkId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ARTIST, UserRole.ADMIN)
  async updateArtwork(
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateArtworkDto,
  ): Promise<ArtworkResponse> {
    return this.artworksService.updateArtwork(artworkId, actor, dto);
  }

  @Get(':idOrSlug')
  async getArtwork(@Param('idOrSlug') idOrSlug: string): Promise<ArtworkResponse> {
    return this.artworksService.getArtworkById(idOrSlug);
  }
}
