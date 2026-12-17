import { IsOptional, IsString } from 'class-validator';

export class ProvisionNfcHceDto {
  @IsOptional()
  @IsString()
  walletAddress?: string;
}

