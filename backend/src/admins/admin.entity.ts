import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn, CreateDateColumn } from 'typeorm';
import { User } from '../users/entities/user.entity';

// Profil admin platform. Admin pertama dibuat lewat seed, admin berikutnya ditambahkan admin lain
// lewat menu "Kelola Administrator". Tidak ada pendaftaran admin lewat halaman publik.
@Entity('admins')
export class Admin {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'users_id' }) // unik lewat relasi OneToOne
  usersId: number;

  // Admin tidak dihapus (jejak audit verified_by organizer tetap utuh), cukup dinonaktifkan
  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'users_id' })
  user: User;
}
