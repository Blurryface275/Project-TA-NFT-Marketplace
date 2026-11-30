import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { InternalApiGuard } from '../common/internal-api-guard';
import { AccountRecoveryService } from './account-recovery.service';

export class CreateRecoveryDto {
  @IsInt()
  userId: number;

  @IsString()
  @Length(16, 16, { message: 'NIK wajib 16 digit' })
  nik: string;

  @IsString()
  @Length(10, 500, { message: 'Alasan 10–500 karakter' })
  reason: string;
}

export class RecoveryPasskeyDto {
  @IsInt()
  userId: number;

  @IsString()
  @IsNotEmpty()
  pubX: string;

  @IsString()
  @IsNotEmpty()
  pubY: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  credentialId: string;
}

export class ReviewRecoveryDto {
  @IsInt()
  adminUserId: number;

  @IsIn(['APPROVE', 'REJECT'])
  action: 'APPROVE' | 'REJECT';

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string;
}

// Menu "Hubungi admin" untuk pengguna yang kehilangan passkey: /api/account-recovery
@UseGuards(InternalApiGuard)
@Controller('account-recovery')
export class AccountRecoveryController {
  constructor(private readonly service: AccountRecoveryService) {}

  @Post()
  create(@Body() dto: CreateRecoveryDto) {
    return this.service.create(dto.userId, dto.nik, dto.reason);
  }

  @Get('me')
  getMine(@Query('userId', ParseIntPipe) userId: number) {
    return this.service.getMine(userId);
  }

  @Post('passkey')
  registerPasskey(@Body() dto: RecoveryPasskeyDto) {
    return this.service.registerNewPasskey(
      dto.userId,
      dto.pubX,
      dto.pubY,
      dto.credentialId,
    );
  }
}

// Panel admin pemulihan akun: /api/admin/account-recovery
@UseGuards(InternalApiGuard)
@Controller('admin/account-recovery')
export class AdminAccountRecoveryController {
  constructor(private readonly service: AccountRecoveryService) {}

  @Get()
  list(
    @Query('adminUserId', ParseIntPipe) adminUserId: number,
    @Query('status') status = 'PENDING',
  ) {
    return this.service.list(adminUserId, status);
  }

  @Patch(':id/review')
  review(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewRecoveryDto) {
    return this.service.review(id, dto.adminUserId, dto.action, dto.note);
  }
}
