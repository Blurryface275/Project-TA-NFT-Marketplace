import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// Conflict Exception (HTTP 409) digunakan untuk error ketika user sudah terdaftar
// Unauthorized Exception (HTTP 401) digunakan untuk error ketika login gagal
import { User } from '../users/entities/user.entity';
import {
  Customer,
  IdentityStatus,
} from '../customers/entities/customer.entity';
import { PasskeyCredential } from './entities/passkey-credential.entity';
import { KycRecord } from '../customers/entities/kyc-record.entity';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { SetupWalletDto } from './dto/setup-wallet.dto';

import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull } from 'typeorm';

import * as bcrypt from 'bcryptjs';
import { VerifyOtpDto } from './dto/verify-otp.dto';

import crypto from 'crypto';
import { MailService } from './mail.service';
import {
  createPublicClient,
  createWalletClient,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { TICKET_CONTRACT_ABI } from '../tickets/ticket-abi';
import { hashNik } from '../common/nik-hash';
import { checkPassword } from '../common/password-policy';

// Batas login gagal berturut-turut per email (NIST SP 800-63B-4 bagian 3.2.2: maksimal 100, boleh lebih ketat)
export const MAX_FAILED_LOGINS = 10;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

@Injectable()
export class AuthService {
  // shortcut: hitungan login gagal disimpan di memori, hilang kalau server restart; pindah ke kolom tabel users kalau backend dijalankan lebih dari satu instance
  private readonly failedLogins = new Map<
    string,
    { count: number; lockedUntil: number }
  >();

  constructor(
    @InjectRepository(User) // digunakan untuk memberikan akses ke repository tabel users
    private readonly userRepository: Repository<User>, // hasil tabel users dipetakan ke variabel userRepository
    private readonly dataSource: DataSource, // wajib hukumnya krn dibutuhin buat jalanin DB Transaction saat registrasi (nanti insert ke tabel user, customer, passkey)
    private readonly mailService: MailService,
    @Optional() private readonly configService?: ConfigService,
  ) {}
  async register(registerDto: RegisterDto) {
    // cek dulu apakah email udh dipake apa blom
    // di sini querynya lg nyari data di tabel user, berdasarkan email yg dikirim
    const existingUser = await this.userRepository.findOne({
      where: { email: registerDto.email },
    });

    // jika udh ada -> throw error 409 Conflict
    if (existingUser) {
      throw new ConflictException(
        'Anda sudah terdaftar menggunakan email ini. Silahkan login.',
      );
    } // kalau gaada lanjut step berikutnya

    // Cek password ke daftar password umum dan kata yang terkait pengguna (NIST SP 800-63B-4)
    const passwordProblem = checkPassword(registerDto.password, [
      registerDto.name,
      ...registerDto.name.split(/\s+/),
      registerDto.email.split('@')[0],
    ]);
    if (passwordProblem) {
      throw new BadRequestException(passwordProblem);
    }

    // Akun penyelenggara tidak punya NIK, dompet, maupun baris customers
    const isOrganizerAccount = registerDto.accountType === 'ORGANIZER';
    let computedNikHash = '';
    if (!isOrganizerAccount) {
      // Validasi & Hashing NIK KTP (UU PDP Compliance: NIK mentah di-hash lalu dibuang dari RAM)
      const cleanNik = (registerDto.nik || '').trim();
      if (!/^\d{16}$/.test(cleanNik)) {
        throw new BadRequestException('NIK wajib terdiri dari 16 digit angka sesuai KTP fisik.');
      }
      computedNikHash = hashNik(
        cleanNik,
        this.configService?.get<string>('NIK_HASH_PEPPER'),
      );

      // Cegah 1 NIK didaftarkan untuk banyak akun (Anti-Sybil 1 NIK == 1 Akun)
      const existingCustomerNik = await this.dataSource.query(
        'SELECT id FROM kyc_records WHERE nik_hash = ? LIMIT 1',
        [computedNikHash],
      );
      if (existingCustomerNik && existingCustomerNik.length > 0) {
        throw new ConflictException('NIK KTP ini sudah pernah terdaftar pada akun lain.');
      }
    }

    // hash password + salt
    const salt = await bcrypt.genSalt(10); // ini salt dihasilkan pakai algoritma CSPRNG
    const hashedPassword = await bcrypt.hash(registerDto.password, salt); // password di enkripsi pakai bcrypt

    // Generate kode OTP 6 digit menggunakan CSPRNG (crypto.randomInt) yang aman secara kriptografi
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 menit dari sekarang

    // Insert user baru ke table dalam DB
    const result = await this.dataSource.transaction(async (manager) => {
      // buat dan simpan user baru
      // pakai manager krn lg di dalam transaction
      const user = manager.create(User, {
        name: registerDto.name,
        email: registerDto.email,
        password: hashedPassword,
        isEmailVerified: false,
        emailVerificationToken: otp,
        emailVerificationExpires: otpExpires,
      });
      const savedUser = await manager.save(user);

      // Password dan kode OTP tidak boleh ikut dikirim balik (OTP cuma lewat email)
      const {
        password,
        emailVerificationToken,
        emailVerificationExpires,
        ...safeUser
      } = savedUser;

      if (isOrganizerAccount) {
        return { ...safeUser, walletAddress: null };
      }

      // lanjut insert customer (walletAddress bisa null pada Tahap 1)
      const customer = manager.create(Customer, {
        walletAddress: registerDto.walletAddress || null,
        usersId: savedUser.id,
      });
      const savedCustomer = await manager.save(customer);

      // Data KYC: cuma hash NIK, verified_at diisi setelah registerIdentity on-chain berhasil
      await manager.save(
        manager.create(KycRecord, {
          fullName: registerDto.name,
          nikHash: computedNikHash,
          customersId: savedCustomer.id,
        }),
      );

      // lanjut insert passkey credential jika disertakan
      if (registerDto.pubX && registerDto.pubY && registerDto.credentialId) {
        const passkeyCredential = manager.create(PasskeyCredential, {
          publicKeyX: registerDto.pubX,
          publicKeyY: registerDto.pubY,
          credentialId: registerDto.credentialId,
          counter: 0,
          customersId: savedCustomer.id,
        });
        await manager.save(passkeyCredential);
      }

      return {
        ...safeUser,
        walletAddress: savedCustomer.walletAddress,
      };
    });

    // Cadangan buat development kalau email gagal terkirim
    if (process.env.NODE_ENV !== 'production') {
      console.log(
        `📧 [OTP Register] Kode verifikasi untuk ${registerDto.email}: ${otp} (Masa berlaku 10 menit)`,
      );
    }

    // Email dikirim setelah commit dan tidak ditunggu: kalau Mailtrap error,
    // pengguna tetap lanjut ke halaman OTP dan bisa pakai "kirim ulang"
    void this.mailService.sendOtpEmail(registerDto.email, registerDto.name, otp);

    return result;
  }

  async login(loginDto: LoginDto) {
    // Tolak dulu kalau email ini sedang dikunci karena terlalu banyak login gagal
    const emailKey = String(loginDto.email).toLowerCase();
    const failed = this.failedLogins.get(emailKey);
    if (failed && failed.lockedUntil > Date.now()) {
      throw new UnauthorizedException(
        'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.',
      );
    }

    // Cari user dari email dan sertakan relasi customernya
    const user = await this.userRepository.findOne({
      where: { email: loginDto.email },
      relations: { customer: true },
    });

    // bandingkan passowrd input dengan hashedPassowrd pada DB
    const isPasswordValid =
      !!user && (await bcrypt.compare(loginDto.password, user.password));

    // Email tidak ditemukan atau password salah -> catat gagal, lalu throw error 401
    if (!user || !isPasswordValid) {
      const count = (failed && failed.lockedUntil === 0 ? failed.count : 0) + 1;
      this.failedLogins.set(emailKey, {
        count: count >= MAX_FAILED_LOGINS ? 0 : count,
        lockedUntil: count >= MAX_FAILED_LOGINS ? Date.now() + LOGIN_LOCK_MS : 0,
      });
      throw new UnauthorizedException('Email atau password salah');
    }
    this.failedLogins.delete(emailKey);
    // pengecekan tambahan setelah password -> email terverifikasi
    if (user.isEmailVerified === false){
      throw new UnauthorizedException('Email belum terverifikasi. Silahkan cek email dan masukkan kode OTP verifikasi anda');
    }

    // Check role : ADMIN -> ORGANIZER (hanya status ACTIVE) -> CUSTOMER -> ORGANIZER_PENDING.
    // ORGANIZER_PENDING = akun penyelenggara yang belum disetujui (belum mengajukan, PENDING, REJECTED, atau SUSPENDED)
    const admin = await this.dataSource.query(
      'SELECT id, is_active FROM admins WHERE users_id = ? LIMIT 1',
      [user.id],
    );
    const isAdmin = admin && admin.length > 0;
    if (isAdmin && !Number(admin[0].is_active)) {
      throw new UnauthorizedException('Akun admin ini sudah dinonaktifkan.');
    }
    // Pengajuan PENDING/REJECTED/SUSPENDED belum boleh dapat menu organizer
    const organizer = isAdmin
      ? []
      : await this.dataSource.query(
          "SELECT id, organization_name FROM organizers WHERE users_id = ? AND status = 'ACTIVE' LIMIT 1",
          [user.id],
        );
    const isOrganizer = organizer && organizer.length > 0; // syarat unutk isORganizer bernilai true adlaah organizer ditemukan dan panjang array > 0
    const role = isAdmin
      ? 'ADMIN'
      : isOrganizer
        ? 'ORGANIZER'
        : user.customer
          ? 'CUSTOMER'
          : 'ORGANIZER_PENDING';
    // Hapus password dari hasil response
    const { password, ...result } = user;
    return {
      ...result,
      walletAddress: user.customer?.walletAddress || '',
      role,
      organizersId: isOrganizer ? organizer[0].id : null,
      organizationName: isOrganizer ? organizer[0].organization_name : null,
    };
  }

  async setupWallet(setupWalletDto: SetupWalletDto) {
    const user = await this.userRepository.findOne({
      where: { id: setupWalletDto.userId },
      relations: { customer: { kycRecord: true } },
    });

    if (!user || !user.customer) {
      throw new NotFoundException('Customer tidak ditemukan untuk akun ini.');
    }

    // 1. MySQL dulu: simpan wallet + passkey dan commit dengan identity_status PENDING
    const savedPasskey = await this.dataSource.transaction(async (manager) => {
      // Cek + simpan dalam satu UPDATE: dua aktivasi bersamaan tidak bisa sama-sama lolos
      const claim = await manager.update(
        Customer,
        { id: user.customer.id, walletAddress: IsNull() },
        {
          walletAddress: setupWalletDto.walletAddress,
          ...(user.customer.kycRecord
            ? { identityStatus: IdentityStatus.PENDING }
            : {}),
        },
      );
      if (!claim.affected) {
        throw new ConflictException(
          'Dompet akun ini sudah terdaftar. Silakan login ulang.',
        );
      }

      const passkeyCredential = manager.create(PasskeyCredential, {
        publicKeyX: setupWalletDto.pubX,
        publicKeyY: setupWalletDto.pubY,
        credentialId: setupWalletDto.credentialId,
        counter: 0,
        customersId: user.customer.id,
      });
      return manager.save(passkeyCredential);
    });

    // 2. Baru kirim registerIdentity ke Sepolia, lalu set ACTIVE (atau batalkan aktivasi jika gagal)
    const identityTxHash = user.customer.kycRecord
      ? await this.registerIdentityOnChain(
          user.customer.id,
          savedPasskey.id,
          setupWalletDto.walletAddress,
          user.customer.kycRecord.nikHash,
        )
      : null;

    return {
      success: true,
      message: 'Dompet tiket berhasil diaktifkan.',
      walletAddress: setupWalletDto.walletAddress,
      ...(identityTxHash ? { identityTxHash } : {}),
    };
  }

  // Kirim registerIdentity lalu tulis hasil akhirnya ke MySQL.
  // Gagal -> aktivasi dibatalkan (passkey dihapus, wallet dikosongkan) supaya pengguna bisa aktivasi ulang.
  private async registerIdentityOnChain(
    customerId: number,
    passkeyId: number,
    walletAddress: string,
    nikHash: string,
  ): Promise<`0x${string}` | null> {
    const rpcUrl = this.configService?.get<string>('SEPOLIA_RPC_URL');
    const privateKey = this.configService?.get<string>('ADMIN_PRIVATE_KEY') as
      | `0x${string}`
      | undefined;
    const contractAddress = this.configService?.get<string>(
      'TICKET_CONTRACT_ADDRESS',
    ) as `0x${string}` | undefined;

    // Konfigurasi chain belum ada (mis. unit test / dev lokal): status tetap PENDING
    if (!rpcUrl || !privateKey || !contractAddress) return null;

    let identityTxHash: `0x${string}` | null = null;
    try {
      const account = privateKeyToAccount(privateKey);
      const publicClient = createPublicClient({
        chain: sepolia,
        transport: http(rpcUrl),
      });
      const walletClient = createWalletClient({
        account,
        chain: sepolia,
        transport: http(rpcUrl),
      });

      identityTxHash = await walletClient.writeContract({
        address: contractAddress,
        abi: TICKET_CONTRACT_ABI,
        functionName: 'registerIdentity',
        args: [walletAddress as `0x${string}`, nikHash as `0x${string}`],
      });

      const receipt = await publicClient.waitForTransactionReceipt({
        hash: identityTxHash,
      });
      if (receipt.status !== 'success') {
        throw new Error(
          `Transaksi registerIdentity reverted (tx: ${identityTxHash})`,
        );
      }
    } catch (chainErr: unknown) {
      await this.dataSource.transaction(async (manager) => {
        await manager.delete(PasskeyCredential, { id: passkeyId });
        await manager.update(
          Customer,
          { id: customerId },
          { walletAddress: null, identityStatus: IdentityStatus.FAILED },
        );
      });
      const errMsg =
        (chainErr as { shortMessage?: string; message?: string })
          ?.shortMessage ||
        (chainErr instanceof Error ? chainErr.message : String(chainErr));
      throw new InternalServerErrorException(
        `Gagal mendaftarkan identitas ke Sepolia: ${errMsg}. Aktivasi dompet dibatalkan, silakan aktivasi ulang.`,
      );
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        Customer,
        { id: customerId },
        { identityStatus: IdentityStatus.ACTIVE },
      );
      await manager.update(
        KycRecord,
        { customersId: customerId },
        { verifiedAt: new Date() },
      );
    });
    console.log(
      `✅ [AuthService] registerIdentity aktif on-chain untuk ${walletAddress} (tx: ${identityTxHash})`,
    );
    return identityTxHash;
  }

  // Method untuk verifikasi kode OTP dari input user
  async verifyOtp(dto: VerifyOtpDto){
    const user = await this.userRepository.findOne({
      where: { 
        email: dto.email
      },
    });

    if (!user){
      throw new NotFoundException('Pengguna dengan email ini tidak ditemukan.');
    }

    if (user.isEmailVerified){
      return{
        success: true,
        message: 'Email sudah terverifikasi. Silahkan login.',
      };
    }

    // Pnegecekan apakah kode OTP sdh sesuai
    if (user.emailVerificationToken !== dto.otp){
      throw new BadRequestException('Kode OTP salah atau tidak valid.');
    }

    // Pengecekan apakah kode OTP sdh kadaluarsa
    if(
      user.emailVerificationExpires &&
      new Date() > user.emailVerificationExpires
    ){
      throw new BadRequestException(
        'Kode OTP kadaluarsa. Silahkan request kode OTP baru.'
      );
    }
    
     // Tandai email sudah terverifikasi dan hapus token sementara
    user.isEmailVerified = true;
    user.emailVerificationToken = null;
    user.emailVerificationExpires = null;
    await this.userRepository.save(user);
    console.log(`✅ [AuthService] Email ${user.email} berhasil diverifikasi!`);
    return {
      success: true,
      message: 'Email berhasil diverifikasi! Silakan login ke akun Anda.',
    }  
  }

  // Method untuk kirim ulang kode OTP baru
  async resendOtp(email: string){
    const user = await this.userRepository.findOne({ where : {
      email
    }});

    if (!user){
      throw new NotFoundException('Pengguna tidak ditemukan.');
    }

    if (user.isEmailVerified){
      throw new BadRequestException('Email Anda sudah terverifikasi.');
    }

    // Perhitungan OTP baru (6 digit) dengan CSPRNG crypto
    const newOtp = crypto.randomInt(100000, 1000000).toString();
    user.emailVerificationToken = newOtp;
    // Perhitungan expired OTP (10 menit dari sekarang)
    user.emailVerificationExpires = new Date(Date.now() + 10 * 60 * 1000); 

    // Simpan kembali perubahan data user
    await this.userRepository.save(user);

    if (process.env.NODE_ENV !== 'production') {
      console.log(`✅ [AuthService] OTP baru untuk ${email}: ${newOtp} (Masa berlaku 10 menit)`);
    }

    // Ditunggu (maksimal ~10 detik karena timeout transporter) supaya pesannya jujur
    const sent = await this.mailService.sendOtpEmail(email, user.name, newOtp);

    return {
      success: sent,
      message: sent
        ? 'Kode OTP baru berhasil dikirim ke email Anda.'
        : 'Gagal mengirim email OTP. Coba kirim ulang beberapa saat lagi.',
    }

  }

  
}
