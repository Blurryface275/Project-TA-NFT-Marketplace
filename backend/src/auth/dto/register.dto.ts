import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../../common/password-policy';

// Dto adalah Data Transfer Object yang mendeskripsikan bagaimana object itu hrs dikirimkan dalam jaringan
export class RegisterDto {
  @IsNotEmpty({ message: 'Nama tidak boleh kosong' })
  @IsString()
  name: string;

  @IsNotEmpty({ message: 'Email tidak boleh kosong' })
  @IsEmail({}, { message: 'Format email tidak valid' })
  email: string;

  // CUSTOMER (default) = pembeli tiket, wajib NIK.
  // ORGANIZER = akun penyelenggara: tanpa NIK dan dompet, diverifikasi lewat NPWP saat pengajuan.
  @IsOptional()
  @IsIn(['CUSTOMER', 'ORGANIZER'], { message: 'Jenis akun tidak valid' })
  accountType?: 'CUSTOMER' | 'ORGANIZER';

  @ValidateIf((o: RegisterDto) => o.accountType !== 'ORGANIZER')
  @IsNotEmpty({ message: 'NIK tidak boleh kosong' })
  @IsString()
  @MinLength(16, { message: 'NIK wajib 16 digit angka sesuai KTP' })
  nik?: string;

  @IsNotEmpty({ message: 'Password tidak boleh kosong' })
  @IsString()
  // Aturan lengkap (daftar password umum, byte bcrypt) dicek di AuthService lewat checkPassword
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: `Password minimal ${PASSWORD_MIN_LENGTH} karakter`,
  })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password maksimal ${PASSWORD_MAX_LENGTH} karakter`,
  })
  password: string;

  // Data Kriptografi Passkey & Smart Account (Opsional pada Tahap 1 Progressive Onboarding)
  @IsOptional()
  @IsString()
  pubX?: string;

  @IsOptional()
  @IsString()
  pubY?: string;

  @IsOptional()
  @IsString()
  credentialId?: string;

  @IsOptional()
  @IsString()
  walletAddress?: string;
} // mengisyaratkan data apa aja yang harus dikirimkan oleh client pada saat register
