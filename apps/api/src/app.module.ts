import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { ArtworksModule } from './artworks/artworks.module';
import { AuthModule } from './auth/auth.module';
import { BiddingModule } from './bidding/bidding.module';
import { CommerceModule } from './commerce/commerce.module';
import { GalleriesModule } from './galleries/galleries.module';
import { HealthModule } from './health/health.module';
import { MediaModule } from './media/media.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { SearchModule } from './search/search.module';
import { ShippingModule } from './shipping/shipping.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: Number(config.get<string>('RATE_LIMIT_TTL_SECONDS') ?? 60) * 1000,
          limit: Number(config.get<string>('RATE_LIMIT_MAX_REQUESTS') ?? 120),
        },
      ],
    }),
    PrismaModule,
    RedisModule,
    MediaModule,
    SearchModule,
    AuthModule,
    ArtworksModule,
    GalleriesModule,
    CommerceModule,
    BiddingModule,
    PaymentsModule,
    ShippingModule,
    AdminModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
