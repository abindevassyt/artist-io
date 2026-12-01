import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ArtworksController } from './artworks.controller';
import { ArtworksService } from './artworks.service';
import { CategoriesController } from './categories.controller';

@Module({
  imports: [AuthModule],
  controllers: [ArtworksController, CategoriesController],
  providers: [ArtworksService],
  exports: [ArtworksService],
})
export class ArtworksModule {}
