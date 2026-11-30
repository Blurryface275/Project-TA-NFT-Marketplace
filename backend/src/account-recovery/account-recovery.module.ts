import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountRecoveryRequest } from './account-recovery-request.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Admin } from '../admins/admin.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  AccountRecoveryController,
  AdminAccountRecoveryController,
} from './account-recovery.controller';
import { AccountRecoveryService } from './account-recovery.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountRecoveryRequest, Customer, Admin]),
    NotificationsModule,
  ],
  controllers: [AccountRecoveryController, AdminAccountRecoveryController],
  providers: [AccountRecoveryService],
})
export class AccountRecoveryModule {}
