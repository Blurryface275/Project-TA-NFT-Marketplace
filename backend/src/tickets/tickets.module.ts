import { Module } from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { TicketsController } from './tickets.controller';
import { EventsModule } from '../events/events.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { NfcModule } from '../nfc/nfc.module';
import { Order } from './entities/order.entity';
import { Customer } from '../customers/entities/customer.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { EventsService } from '../events/events.service';
import { ConfigService } from '@nestjs/config';
import { TicketCache } from './entities/ticket-cache.entity';
import { ResaleListing } from './entities/resale-listing.entity';
import { PasskeyCredential } from '../auth/entities/passkey-credential.entity';

@Module({
  // Impor EventsModule spy TicketsService bisa baca data kuota event dari database
  imports: [
    TypeOrmModule.forFeature([Order, TicketCache, ResaleListing, Customer, PasskeyCredential]), // daftarin entity
    EventsModule, // harus di import spy service bisa akses data event/kuota
    AuthModule, // untuk akses MailService
    NotificationsModule, // simpan notifikasi pengguna
    NfcModule, // integrasi NFC reader
  ],
  controllers: [TicketsController],
  providers: [TicketsService],
  exports: [TicketsService],
})
export class TicketsModule {

}
