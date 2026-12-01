import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from '../auth/auth.module';
import { CommerceModule } from '../commerce/commerce.module';
import { BiddingBroadcasterService } from './bidding-broadcaster.service';
import { BiddingController } from './bidding.controller';
import { BiddingGateway } from './bidding.gateway';
import { BiddingService } from './bidding.service';

@Module({
  imports: [AuthModule, CommerceModule, JwtModule.register({})],
  controllers: [BiddingController],
  providers: [BiddingBroadcasterService, BiddingService, BiddingGateway],
  exports: [BiddingService],
})
export class BiddingModule {}
