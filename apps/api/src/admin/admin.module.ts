import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminController, DisputesController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [AuthModule],
  controllers: [AdminController, DisputesController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
