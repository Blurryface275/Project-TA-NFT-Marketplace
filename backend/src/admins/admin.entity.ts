import { Entity, PrimaryGeneratedColumn, Column, OneToOne, JoinColumn } from 'typeorm';
import { User } from '../users/entities/user.entity';

// Profil admin platform. Dibuat hanya lewat seed, tidak ada pendaftaran admin.
@Entity('admins')
export class Admin {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'users_id' }) // unik lewat relasi OneToOne
  usersId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'users_id' })
  user: User;
}
