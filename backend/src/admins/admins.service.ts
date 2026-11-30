import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Admin } from './admin.entity';
import { User } from '../users/entities/user.entity';
import { checkPassword } from '../common/password-policy';

// Menu "Kelola Administrator": admin aktif bisa menambah admin baru dan menonaktifkan/mengaktifkan admin lain.
@Injectable()
export class AdminsService {
  constructor(
    @InjectRepository(Admin) private readonly adminRepo: Repository<Admin>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  private async assertActiveAdmin(userId: number): Promise<Admin> {
    const admin = await this.adminRepo.findOne({ where: { usersId: userId, isActive: true } });
    if (!admin) throw new ForbiddenException('Hanya admin aktif yang boleh mengelola administrator.');
    return admin;
  }

  async list(adminUserId: number) {
    await this.assertActiveAdmin(adminUserId);
    const admins = await this.adminRepo.find({ relations: { user: true }, order: { id: 'ASC' } });
    // Ambil field user satu per satu supaya hash password tidak ikut terkirim
    return admins.map((a) => ({
      id: a.id,
      name: a.user.name,
      email: a.user.email,
      isActive: a.isActive,
      createdAt: a.createdAt,
      isSelf: a.usersId === adminUserId,
    }));
  }

  async create(adminUserId: number, name: string, email: string, password: string) {
    await this.assertActiveAdmin(adminUserId);
    const cleanEmail = email.trim().toLowerCase();
    if (await this.userRepo.exists({ where: { email: cleanEmail } })) {
      throw new ConflictException('Email ini sudah dipakai akun lain.');
    }
    const problem = checkPassword(password, [name, ...name.split(/\s+/), cleanEmail.split('@')[0]]);
    if (problem) throw new BadRequestException(problem);

    const hashed = await bcrypt.hash(password, 10);
    return this.dataSource.transaction(async (manager) => {
      // Email langsung dianggap terverifikasi: akun dibuat oleh admin, bukan lewat pendaftaran publik
      const user = await manager.save(User, {
        name: name.trim(),
        email: cleanEmail,
        password: hashed,
        isEmailVerified: true,
      });
      const admin = await manager.save(Admin, { usersId: user.id, isActive: true });
      return { id: admin.id, name: user.name, email: user.email, isActive: true };
    });
  }

  async setActive(adminUserId: number, targetAdminId: number, active: boolean) {
    const self = await this.assertActiveAdmin(adminUserId);
    if (self.id === targetAdminId) {
      throw new BadRequestException('Tidak bisa mengubah status akun admin sendiri.');
    }
    const target = await this.adminRepo.findOne({ where: { id: targetAdminId } });
    if (!target) throw new NotFoundException('Admin tidak ditemukan.');
    if (target.isActive === active) return { id: target.id, isActive: active };

    // Admin yang mengubah selalu aktif dan bukan target, jadi minimal satu admin aktif tetap ada
    await this.adminRepo.update({ id: target.id }, { isActive: active });
    return { id: target.id, isActive: active };
  }
}
