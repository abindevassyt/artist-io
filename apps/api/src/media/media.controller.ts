import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MediaStorageService } from './media-storage.service';

@Controller('media')
export class MediaController {
  constructor(
    @Inject(MediaStorageService) private readonly mediaStorageService: MediaStorageService,
  ) {}

  @Get('signed')
  async serveSignedPreview(
    @Query('key') key: string | undefined,
    @Query('expires') expires: string | undefined,
    @Query('sig') sig: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, contentType } = await this.mediaStorageService.verifyAndReadPreview(
      key,
      expires,
      sig,
    );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }
}
