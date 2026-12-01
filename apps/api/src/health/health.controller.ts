import { Controller, Get, HttpCode, HttpStatus, Inject } from '@nestjs/common';
import type { HealthCheckResponse } from '@art-gallery/shared';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async getHealth(): Promise<HealthCheckResponse> {
    return this.healthService.check();
  }
}
