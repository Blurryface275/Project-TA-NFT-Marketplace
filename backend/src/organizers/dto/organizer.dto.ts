import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Matches, MaxLength, Min } from 'class-validator';
import { OrganizerType } from '../entities/organizer.entity';

export class ApplyOrganizerDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  userId: number;

  @IsEnum(OrganizerType, { message: 'Jenis organizer tidak valid' })
  organizerType: OrganizerType;

  @IsString()
  @Length(3, 100, { message: 'Nama organizer 3–100 karakter' })
  organizationName: string;

  @IsOptional()
  @Matches(/^\d{13}$/, { message: 'NIB harus 13 digit angka' })
  nib?: string;

  @Matches(/^\d{15,16}$/, { message: 'NPWP harus 15 atau 16 digit angka' })
  npwp: string;

  @Matches(/^(\+62|0)\d{8,13}$/, { message: 'Nomor telepon tidak valid' })
  phone: string;

  @IsString()
  @Length(10, 300, { message: 'Alamat 10–300 karakter' })
  address: string;
}

export class ReviewOrganizerDto {
  @IsInt()
  adminUserId: number;

  @IsIn(['APPROVE', 'REJECT'])
  decision: 'APPROVE' | 'REJECT';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminActionDto {
  @IsInt()
  adminUserId: number;
}
