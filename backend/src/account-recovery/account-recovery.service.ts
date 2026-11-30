import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThan, Repository } from 'typeorm';
import {
  AccountRecoveryRequest,
  RecoveryStatus,
} from './account-recovery-request.entity';
import { Customer } from '../customers/entities/customer.entity';
import { PasskeyCredential } from '../auth/entities/passkey-credential.entity';
import { Admin } from '../admins/admin.entity';
import { hashNik } from '../common/nik-hash';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/entities/notification.entity';

// Batas permintaan per customer dalam 24 jam, supaya NIK tidak bisa ditebak lewat coba-coba
export const MAX_REQUESTS_PER_DAY = 3;

@Injectable()
export class AccountRecoveryService {
  constructor(
    @InjectRepository(AccountRecoveryRequest)
    private readonly requestRepo: Repository<AccountRecoveryRequest>,
    @InjectRepository(Customer)
    private readonly customerRepo: Repository<Customer>,
    @InjectRepository(Admin)
    private readonly adminRepo: Repository<Admin>,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private async getCustomer(userId: number): Promise<Customer> {
    const customer = await this.customerRepo.findOne({
      where: { usersId: userId },
      relations: { kycRecord: true },
    });
    if (!customer) throw new NotFoundException('Akun pembeli tidak ditemukan.');
    return customer;
  }

  // Pengguna (sudah login email + password) mengajukan pemulihan passkey
  async create(userId: number, nik: string, reason: string) {
    const customer = await this.getCustomer(userId);
    if (!customer.walletAddress || !customer.kycRecord) {
      throw new BadRequestException(
        'Dompet tiket belum aktif, jadi belum ada passkey yang perlu dipulihkan.',
      );
    }

    const open = await this.requestRepo.findOne({
      where: {
        customersId: customer.id,
        status: In([RecoveryStatus.PENDING, RecoveryStatus.APPROVED]),
      },
    });
    if (open) {
      throw new BadRequestException(
        'Masih ada permintaan pemulihan yang belum selesai.',
      );
    }

    const recent = await this.requestRepo.count({
      where: {
        customersId: customer.id,
        createdAt: MoreThan(new Date(Date.now() - 24 * 60 * 60 * 1000)),
      },
    });
    if (recent >= MAX_REQUESTS_PER_DAY) {
      throw new BadRequestException(
        'Terlalu banyak permintaan pemulihan. Coba lagi besok.',
      );
    }

    const cleanNik = nik.trim();
    const nikMatched =
      /^\d{16}$/.test(cleanNik) &&
      hashNik(cleanNik, this.configService.get<string>('NIK_HASH_PEPPER')) ===
        customer.kycRecord.nikHash;

    // NIK salah tetap dicatat (REJECTED) supaya ikut dihitung batas harian
    const saved = await this.requestRepo.save(
      this.requestRepo.create({
        customersId: customer.id,
        reason: reason.trim(),
        nikMatched,
        status: nikMatched ? RecoveryStatus.PENDING : RecoveryStatus.REJECTED,
        reviewNote: nikMatched ? null : 'NIK tidak cocok dengan data KYC akun.',
        reviewedAt: nikMatched ? null : new Date(),
      }),
    );
    if (!nikMatched) {
      throw new BadRequestException('NIK tidak cocok dengan data KYC akun ini.');
    }
    return { id: saved.id, status: saved.status };
  }

  async getMine(userId: number) {
    const customer = await this.getCustomer(userId);
    const latest = await this.requestRepo.findOne({
      where: { customersId: customer.id },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return {
      walletActive: !!customer.walletAddress,
      request: latest
        ? {
            id: latest.id,
            status: latest.status,
            reason: latest.reason,
            reviewNote: latest.reviewNote,
            createdAt: latest.createdAt,
            reviewedAt: latest.reviewedAt,
          }
        : null,
    };
  }

  // Setelah admin menyetujui: simpan passkey baru, alamat dompet & identitas on-chain tidak berubah
  async registerNewPasskey(
    userId: number,
    pubX: string,
    pubY: string,
    credentialId: string,
  ) {
    const customer = await this.getCustomer(userId);
    const approved = await this.requestRepo.findOne({
      where: { customersId: customer.id, status: RecoveryStatus.APPROVED },
    });
    if (!approved) {
      throw new BadRequestException(
        'Belum ada permintaan pemulihan yang disetujui admin.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.save(
        manager.create(PasskeyCredential, {
          publicKeyX: pubX,
          publicKeyY: pubY,
          credentialId,
          counter: 0,
          customersId: customer.id,
        }),
      );
      await manager.update(
        AccountRecoveryRequest,
        { id: approved.id },
        { status: RecoveryStatus.COMPLETED },
      );
    });
    return {
      success: true,
      message: 'Passkey baru terdaftar. Tiket kamu bisa dipakai lagi.',
      walletAddress: customer.walletAddress,
    };
  }

  private async assertActiveAdmin(userId: number): Promise<Admin> {
    const admin = await this.adminRepo.findOne({
      where: { usersId: userId, isActive: true },
    });
    if (!admin) {
      throw new ForbiddenException('Hanya admin aktif yang boleh memproses pemulihan akun.');
    }
    return admin;
  }

  async list(adminUserId: number, status: string) {
    await this.assertActiveAdmin(adminUserId);
    const safeStatus = Object.values(RecoveryStatus).includes(
      status as RecoveryStatus,
    )
      ? (status as RecoveryStatus)
      : RecoveryStatus.PENDING;
    const rows = await this.requestRepo.find({
      where: { status: safeStatus },
      relations: { customer: { user: true, kycRecord: true } },
      order: { createdAt: 'ASC' },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      nikMatched: r.nikMatched,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
      name: r.customer.user.name,
      email: r.customer.user.email,
      kycName: r.customer.kycRecord?.fullName ?? null,
      walletAddress: r.customer.walletAddress,
    }));
  }

  async review(
    id: number,
    adminUserId: number,
    action: 'APPROVE' | 'REJECT',
    note?: string,
  ) {
    const admin = await this.assertActiveAdmin(adminUserId);
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Permintaan tidak ditemukan.');
    if (request.status !== RecoveryStatus.PENDING) {
      throw new BadRequestException('Permintaan ini sudah diproses.');
    }

    const approve = action === 'APPROVE';
    const status = approve ? RecoveryStatus.APPROVED : RecoveryStatus.REJECTED;
    await this.dataSource.transaction(async (manager) => {
      // Cabut semua passkey lama: perangkat yang hilang tidak bisa lagi menandatangani QR tiket
      if (approve) {
        await manager.delete(PasskeyCredential, {
          customersId: request.customersId,
        });
      }
      await manager.update(
        AccountRecoveryRequest,
        { id },
        {
          status,
          reviewedBy: admin.id,
          reviewNote: note?.trim() || null,
          reviewedAt: new Date(),
        },
      );
    });

    this.notificationsService.notify(
      { customerId: request.customersId },
      approve
        ? {
            type: NotificationType.ACCOUNT_RECOVERY_APPROVED,
            title: 'Pemulihan akun disetujui',
            message:
              'Passkey lama sudah dicabut. Daftarkan passkey baru supaya tiket bisa dipakai lagi.',
            link: '/dashboard/recovery',
            referenceId: id,
          }
        : {
            type: NotificationType.ACCOUNT_RECOVERY_REJECTED,
            title: 'Pemulihan akun ditolak',
            message: note?.trim() || 'Permintaan pemulihan akun ditolak admin.',
            link: '/dashboard/recovery',
            referenceId: id,
          },
    );
    return { id, status };
  }
}
