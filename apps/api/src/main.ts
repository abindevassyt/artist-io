import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureAppSecurity } from './common/security.setup';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { rawBody: true });

  const configService = app.get(ConfigService);
  const port = Number(configService.get<string>('API_PORT') ?? 4000);

  configureAppSecurity(app, configService);
  app.enableShutdownHooks();

  await app.listen(port);
  logger.log(`Art Gallery API listening on http://localhost:${port}/api/health`);
}

void bootstrap();
