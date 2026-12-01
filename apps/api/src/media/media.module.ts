import { Global, Module } from '@nestjs/common';
import { ImageProcessorService } from './image-processor.service';
import { MediaController } from './media.controller';
import { MediaStorageService } from './media-storage.service';

@Global()
@Module({
  controllers: [MediaController],
  providers: [MediaStorageService, ImageProcessorService],
  exports: [MediaStorageService, ImageProcessorService],
})
export class MediaModule {}
