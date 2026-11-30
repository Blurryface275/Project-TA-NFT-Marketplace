import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { User } from '../users/entities/user.entity';
import { Admin } from '../admins/admin.entity';
import { MailService } from '../auth/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/entities/notification.entity';
import { Organizer, OrganizerStatus, OrganizerType } from './entities/organizer.entity';
import { OrganizerDocType, OrganizerDocument } from './entities/organizer-document.entity';
import { ApplyOrganizerDto, ReviewOrganizerDto } from './dto/organizer.dto';
import { hashNpwp } from '../common/npwp-hash';

// Folder privat, sengaja di luar uploads/ yang disajikan publik oleh main.ts
export const ORGANIZER_DOC_DIR = join(process.cwd(), 'private-uploads', 'organizer-docs');

export type ApplyFiles = {
  aktaFile?: Express.Multer.File[];
  npwpFile?: Express.Multer.File[];
  ktpFile?: Express.Multer.File[];
};

// Tanda tangan byte awal file, karena mimetype dari klien bisa dipalsukan
const MAGIC: Record<string, { ext: string; bytes: number[] }> = {
  'application/pdf': { ext: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46] },
  'image/png': { ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
};

export function isAllowedDocument(file: Express.Multer.File): boolean {
  const sig = MAGIC[file.mimetype];
  return !!sig && sig.bytes.every((b, i) => file.buffer[i] === b);
}

@Injectable()
export class OrganizersService {
  private readonly logger = new Logger(OrganizersService.name);

  constructor(
    @InjectRepository(Organizer) private readonly organizerRepo: Repository<Organizer>,
    @InjectRepository(OrganizerDocument) private readonly documentRepo: Repository<OrganizerDocument>,
    @InjectRepository(Admin) private readonly adminRepo: Repository<Admin>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly mailService: MailService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  // ===================== Sisi pengguna =====================

  async apply(dto: ApplyOrganizerDto, files: ApplyFiles) {
    const user = await this.userRepo.findOne({ where: { id: dto.userId }, relations: { customer: true } });
    if (!user) throw new NotFoundException('Akun tidak ditemukan.');
    if (!user.isEmailVerified) throw new ForbiddenException('Verifikasi email dulu sebelum mengajukan.');
    // Akun pembeli dan akun penyelenggara dipisah sejak pendaftaran
    if (user.customer) {
      throw new ForbiddenException('Akun pembeli tidak bisa menjadi organizer. Daftar akun penyelenggara terpisah.');
    }
    if (await this.adminRepo.exists({ where: { usersId: user.id } })) {
      throw new ForbiddenException('Akun admin tidak bisa menjadi organizer.');
    }

    const existing = await this.organizerRepo.findOne({ where: { usersId: user.id } });
    if (existing && existing.status !== OrganizerStatus.REJECTED) {
      throw new ConflictException('Akun ini sudah punya pengajuan organizer yang aktif atau sedang diperiksa.');
    }

    const isBusiness = dto.organizerType === OrganizerType.BUSINESS;
    if (isBusiness && !dto.nib) throw new BadRequestException('NIB wajib diisi untuk badan usaha.');

    const docs: { type: OrganizerDocType; file?: Express.Multer.File }[] = [
      ...(isBusiness ? [{ type: OrganizerDocType.AKTA, file: files.aktaFile?.[0] }] : []),
      { type: OrganizerDocType.NPWP, file: files.npwpFile?.[0] },
      { type: OrganizerDocType.KTP, file: files.ktpFile?.[0] },
    ];
    for (const { type, file } of docs) {
      if (!file) throw new BadRequestException(`Dokumen ${type} wajib diunggah.`);
      if (!isAllowedDocument(file)) throw new BadRequestException(`Dokumen ${type} harus file PDF, JPG, atau PNG asli.`);
    }

    // NIB/NPWP tidak boleh dipakai organizer lain, kecuali pengajuan yang sudah ditolak
    const npwpHash = hashNpwp(dto.npwp, process.env.NPWP_HASH_PEPPER);
    const numbers = [{ npwpHash }, ...(isBusiness ? [{ nib: dto.nib }] : [])];
    const duplicate = await this.organizerRepo.findOne({
      where: numbers.map((n) => ({ ...n, status: Not(OrganizerStatus.REJECTED), usersId: Not(user.id) })),
    });
    if (duplicate) throw new ConflictException('NIB atau NPWP sudah dipakai organizer lain.');

    // File ditulis dulu; kalau transaksi DB gagal, file dihapus lagi
    await mkdir(ORGANIZER_DOC_DIR, { recursive: true });
    const stored = await Promise.all(
      docs.map(async ({ type, file }) => {
        const filePath = `${randomUUID()}.${MAGIC[file!.mimetype].ext}`;
        await writeFile(join(ORGANIZER_DOC_DIR, filePath), file!.buffer);
        return { docType: type, filePath, originalName: file!.originalname.slice(0, 255), mimeType: file!.mimetype, size: file!.size };
      }),
    );

    try {
      const saved = await this.dataSource.transaction(async (manager) => {
        const organizer = await manager.save(Organizer, {
          ...(existing ? { id: existing.id } : {}),
          usersId: user.id,
          organizationName: dto.organizationName.trim(),
          organizerType: dto.organizerType,
          nib: isBusiness ? dto.nib! : null,
          npwpHash,
          npwpLast4: dto.npwp.slice(-4),
          phone: dto.phone,
          address: dto.address.trim(),
          status: OrganizerStatus.PENDING,
          rejectionReason: null,
          verifiedBy: null,
          verifiedAt: null,
          submittedAt: new Date(),
        });
        await manager.insert(OrganizerDocument, stored.map((d) => ({ ...d, organizersId: organizer.id })));
        return organizer;
      });
      return { id: saved.id, status: saved.status };
    } catch (error) {
      await this.removeFiles(stored.map((d) => d.filePath));
      throw error;
    }
  }

  async getMine(userId: number) {
    const organizer = await this.organizerRepo.findOne({ where: { usersId: userId } });
    if (!organizer) throw new NotFoundException('Belum ada pengajuan organizer.');
    return {
      status: organizer.status,
      organizationName: organizer.organizationName,
      organizerType: organizer.organizerType,
      rejectionReason: organizer.rejectionReason,
      submittedAt: organizer.submittedAt,
    };
  }

  // ===================== Sisi admin =====================

  async assertAdmin(userId: number): Promise<Admin> {
    const admin = await this.adminRepo.findOne({ where: { usersId: userId, isActive: true } });
    if (!admin) throw new ForbiddenException('Hanya admin yang boleh mengakses fitur ini.');
    return admin;
  }

  async list(adminUserId: number, status: string) {
    await this.assertAdmin(adminUserId);
    if (!Object.values(OrganizerStatus).includes(status as OrganizerStatus)) {
      throw new BadRequestException('Status tidak valid.');
    }

    const [items, rows] = await Promise.all([
      this.organizerRepo.find({
        where: { status: status as OrganizerStatus },
        relations: { user: true },
        order: { submittedAt: 'ASC', id: 'ASC' }, // antrean: yang paling lama menunggu di atas
      }),
      this.organizerRepo
        .createQueryBuilder('o')
        .select('o.status', 'status')
        .addSelect('COUNT(*)', 'total')
        .groupBy('o.status')
        .getRawMany<{ status: OrganizerStatus; total: string }>(),
    ]);

    const counts = { PENDING: 0, ACTIVE: 0, REJECTED: 0, SUSPENDED: 0 };
    for (const r of rows) if (r.status in counts) counts[r.status] = Number(r.total);
    return { items: items.map((o) => this.toResponse(o)), counts };
  }

  async detail(adminUserId: number, id: number) {
    await this.assertAdmin(adminUserId);
    const organizer = await this.organizerRepo.findOne({
      where: { id },
      relations: { user: true, documents: true },
    });
    if (!organizer) throw new NotFoundException('Organizer tidak ditemukan.');
    return this.toResponse(organizer);
  }

  async getDocument(adminUserId: number, id: number, docId: number) {
    await this.assertAdmin(adminUserId);
    // organizersId ikut di WHERE supaya dokumen organizer lain tidak bisa ditebak lewat docId
    const doc = await this.documentRepo.findOne({ where: { id: docId, organizersId: id } });
    if (!doc) throw new NotFoundException('Dokumen tidak ditemukan.');
    return { stream: createReadStream(join(ORGANIZER_DOC_DIR, doc.filePath)), mimeType: doc.mimeType };
  }

  async review(id: number, dto: ReviewOrganizerDto) {
    const admin = await this.assertAdmin(dto.adminUserId);
    const approve = dto.decision === 'APPROVE';
    const reason = dto.reason?.trim() ?? '';
    if (!approve && reason.length < 10) {
      throw new BadRequestException('Alasan penolakan minimal 10 karakter.');
    }

    const filePaths = await this.dataSource.transaction(async (manager) => {
      // Update bersyarat: kalau dua admin memutuskan bersamaan, hanya satu yang berhasil
      const result = await manager.update(
        Organizer,
        { id, status: OrganizerStatus.PENDING },
        {
          status: approve ? OrganizerStatus.ACTIVE : OrganizerStatus.REJECTED,
          rejectionReason: approve ? null : reason,
          verifiedBy: admin.id,
          verifiedAt: new Date(),
        },
      );
      if (!result.affected) throw new ConflictException('Pengajuan tidak ditemukan atau sudah diputuskan.');

      const docs = await manager.find(OrganizerDocument, { where: { organizersId: id } });
      await manager.delete(OrganizerDocument, { organizersId: id });
      return docs.map((d) => d.filePath);
    });

    // Setelah commit: hapus file dan kirim email. Kegagalannya tidak membatalkan keputusan.
    await this.removeFiles(filePaths);
    const organizer = await this.organizerRepo.findOne({ where: { id }, relations: { user: true } });
    if (organizer) {
      // Organizer yang ditolak boleh mengajukan ulang, jadi tiap keputusan butuh referensi unik
      const decisionRef = `${id}:${Date.now()}`;
      this.notificationsService?.notify(
        { userId: organizer.usersId },
        approve
          ? {
              type: NotificationType.ORGANIZER_APPROVED,
              title: 'Pengajuan organizer disetujui',
              message: `${organizer.organizationName} sudah aktif sebagai penyelenggara dan bisa mulai membuat event.`,
              link: '/dashboard',
              referenceId: decisionRef,
            }
          : {
              type: NotificationType.ORGANIZER_REJECTED,
              title: 'Pengajuan organizer ditolak',
              message: `Pengajuan ${organizer.organizationName} ditolak. Alasan: ${reason}`.slice(0, 500),
              link: '/dashboard',
              referenceId: decisionRef,
            },
      );
      await this.mailService.sendOrganizerDecisionEmail(
        organizer.user.email,
        organizer.user.name,
        organizer.organizationName,
        approve,
        approve ? undefined : reason,
      );
    }
    return { id, status: approve ? OrganizerStatus.ACTIVE : OrganizerStatus.REJECTED };
  }

  async setActive(id: number, adminUserId: number, active: boolean) {
    await this.assertAdmin(adminUserId);
    const from = active ? OrganizerStatus.SUSPENDED : OrganizerStatus.ACTIVE;
    const to = active ? OrganizerStatus.ACTIVE : OrganizerStatus.SUSPENDED;
    const result = await this.organizerRepo.update({ id, status: from }, { status: to });
    if (!result.affected) throw new ConflictException(`Organizer tidak ditemukan atau statusnya bukan ${from}.`);
    return { id, status: to };
  }

  // ===================== Helper =====================

  private toResponse(o: Organizer) {
    return {
      id: o.id,
      organizationName: o.organizationName,
      organizerType: o.organizerType,
      status: o.status,
      nib: o.nib,
      npwpLast4: o.npwpLast4,
      address: o.address,
      phone: o.phone,
      rejectionReason: o.rejectionReason,
      submittedAt: o.submittedAt,
      reviewedAt: o.verifiedAt,
      // Ambil field user satu per satu supaya hash password tidak ikut terkirim
      applicant: { id: o.user.id, name: o.user.name, email: o.user.email },
      documents: o.documents?.map((d) => ({
        id: d.id,
        docType: d.docType,
        originalName: d.originalName,
        mimeType: d.mimeType,
        size: d.size,
      })),
    };
  }

  private async removeFiles(filePaths: string[]) {
    for (const p of filePaths) {
      await unlink(join(ORGANIZER_DOC_DIR, p)).catch((e) =>
        this.logger.error(`Gagal menghapus dokumen ${p}: ${e.message}`),
      );
    }
  }
}
