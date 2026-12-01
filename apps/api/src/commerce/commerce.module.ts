import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AddressesController, CartController, OrdersController } from './commerce.controller';
import { CommerceService } from './commerce.service';

@Module({
  imports: [AuthModule],
  controllers: [AddressesController, CartController, OrdersController],
  providers: [CommerceService],
  exports: [CommerceService],
})
export class CommerceModule {}
