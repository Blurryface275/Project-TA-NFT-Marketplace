import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEmail, IsInt, IsString, Length } from 'class-validator';
import { InternalApiGuard } from '../common/internal-api-guard';
import { AdminsService } from './admins.service';

export class CreateAdminDto {
  @IsInt()
  adminUserId: number;

  @IsString()
  @Length(2, 100, { message: 'Nama 2–100 karakter' })
  name: string;

  @IsEmail({}, { message: 'Format email tidak valid' })
  email: string;

  // Aturan lengkap password dicek di service lewat checkPassword
  @IsString()
  password: string;
}

export class SetAdminActiveDto {
  @IsInt()
  adminUserId: number;

  @IsBoolean()
  active: boolean;
}

// Menu "Kelola Administrator" di panel admin: /api/admin/admins
@UseGuards(InternalApiGuard)
@Controller('admin/admins')
export class AdminsController {
  constructor(private readonly adminsService: AdminsService) {}

  @Get()
  list(@Query('adminUserId', ParseIntPipe) adminUserId: number) {
    return this.adminsService.list(adminUserId);
  }

  @Post()
  create(@Body() dto: CreateAdminDto) {
    return this.adminsService.create(dto.adminUserId, dto.name, dto.email, dto.password);
  }

  @Patch(':id/active')
  setActive(@Param('id', ParseIntPipe) id: number, @Body() dto: SetAdminActiveDto) {
    return this.adminsService.setActive(dto.adminUserId, id, dto.active);
  }
}
