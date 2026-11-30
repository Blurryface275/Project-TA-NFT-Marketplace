import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InternalApiGuard } from '../common/internal-api-guard';
import { NotificationsService } from './notifications.service';

// userId dikirim server Next.js dari session (lewat x-internal-key), sama seperti endpoint lain
@UseGuards(InternalApiGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // GET /api/notifications/unread-count/:userId
  @Get('unread-count/:userId')
  async unreadCount(@Param('userId', ParseIntPipe) userId: number) {
    return { unread: await this.notificationsService.unreadCount(userId) };
  }

  // POST /api/notifications/read  body: { userId, ids }
  @Post('read')
  markRead(@Body() body: { userId: number; ids: number[] }) {
    return this.notificationsService.markRead(Number(body?.userId), body?.ids);
  }

  // POST /api/notifications/read-all  body: { userId }
  @Post('read-all')
  markAllRead(@Body() body: { userId: number }) {
    return this.notificationsService.markAllRead(Number(body?.userId));
  }

  // GET /api/notifications/:userId?page=1
  @Get(':userId')
  list(
    @Param('userId', ParseIntPipe) userId: number,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  ) {
    return this.notificationsService.list(userId, page);
  }
}
