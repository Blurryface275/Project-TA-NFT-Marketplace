import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { User } from '../users/entities/user.entity';
import { Admin } from '../admins/admin.entity';
import { Organizer } from './entities/organizer.entity';
import { OrganizerDocument } from './entities/organizer-document.entity';
import { AdminOrganizersController, OrganizersController } from './organizers.controller';
import { OrganizersService } from './organizers.service';

@Module({
  imports: [TypeOrmModule.forFeature([Organizer, OrganizerDocument, Admin, User]), AuthModule, NotificationsModule],
  controllers: [OrganizersController, AdminOrganizersController],
  providers: [OrganizersService],
})
export class OrganizersModule {}
