import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { InternalApiGuard } from '../common/internal-api-guard';
import { AdminActionDto, ApplyOrganizerDto, ReviewOrganizerDto } from './dto/organizer.dto';
import type { ApplyFiles } from './organizers.service';
import { OrganizersService } from './organizers.service';

// Pengguna mengajukan diri sebagai organizer: /api/organizers
@UseGuards(InternalApiGuard)
@Controller('organizers')
export class OrganizersController {
  constructor(private readonly organizersService: OrganizersService) {}

  @Post('apply')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'aktaFile', maxCount: 1 },
        { name: 'npwpFile', maxCount: 1 },
        { name: 'ktpFile', maxCount: 1 },
      ],
      // Isi file dicek di service (magic bytes) sebelum ditulis ke disk
      { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 3 } },
    ),
  )
  apply(@Body() dto: ApplyOrganizerDto, @UploadedFiles() files: ApplyFiles = {}) {
    return this.organizersService.apply(dto, files);
  }

  @Get('me')
  getMine(@Query('userId', ParseIntPipe) userId: number) {
    return this.organizersService.getMine(userId);
  }
}

// Panel admin verifikasi organizer: /api/admin/organizers
@UseGuards(InternalApiGuard)
@Controller('admin/organizers')
export class AdminOrganizersController {
  constructor(private readonly organizersService: OrganizersService) {}

  @Get()
  list(@Query('adminUserId', ParseIntPipe) adminUserId: number, @Query('status') status = 'PENDING') {
    return this.organizersService.list(adminUserId, status);
  }

  @Get(':id')
  detail(@Param('id', ParseIntPipe) id: number, @Query('adminUserId', ParseIntPipe) adminUserId: number) {
    return this.organizersService.detail(adminUserId, id);
  }

  @Get(':id/documents/:docId')
  async document(
    @Param('id', ParseIntPipe) id: number,
    @Param('docId', ParseIntPipe) docId: number,
    @Query('adminUserId', ParseIntPipe) adminUserId: number,
  ) {
    const { stream, mimeType } = await this.organizersService.getDocument(adminUserId, id, docId);
    return new StreamableFile(stream, { type: mimeType, disposition: 'inline' });
  }

  @Patch(':id/review')
  review(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewOrganizerDto) {
    return this.organizersService.review(id, dto);
  }

  @Patch(':id/suspend')
  suspend(@Param('id', ParseIntPipe) id: number, @Body() dto: AdminActionDto) {
    return this.organizersService.setActive(id, dto.adminUserId, false);
  }

  @Patch(':id/reactivate')
  reactivate(@Param('id', ParseIntPipe) id: number, @Body() dto: AdminActionDto) {
    return this.organizersService.setActive(id, dto.adminUserId, true);
  }
}
