import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToOne,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Admin } from '../../admins/admin.entity';
import { OrganizerDocument } from './organizer-document.entity';

export enum OrganizerStatus {
  PENDING = 'PENDING', // menunggu diperiksa admin
  ACTIVE = 'ACTIVE', // disetujui, boleh membuat event
  REJECTED = 'REJECTED', // ditolak, boleh mengajukan ulang
  SUSPENDED = 'SUSPENDED', // ditangguhkan admin, tidak boleh membuat event
}

export enum OrganizerType {
  INDIVIDUAL = 'INDIVIDUAL',
  BUSINESS = 'BUSINESS',
}

@Entity('organizers')
export class Organizer {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'organization_name', length: 100 })
  organizationName: string;

  @Column({ type: 'enum', enum: OrganizerStatus, default: OrganizerStatus.PENDING })
  status: OrganizerStatus;

  @Column({ name: 'organizer_type', type: 'enum', enum: OrganizerType, default: OrganizerType.BUSINESS })
  organizerType: OrganizerType;

  // Nomor legal boleh null hanya untuk organizer hasil seed lama
  @Column({ type: 'varchar', length: 13, nullable: true })
  nib: string | null;

  // NPWP asli tidak disimpan: cuma hash HMAC (cek duplikat) dan 4 digit terakhir (dicocokkan admin dengan kartu NPWP)
  @Column({ name: 'npwp_hash', type: 'varchar', length: 66, nullable: true })
  npwpHash: string | null;

  @Column({ name: 'npwp_last4', type: 'char', length: 4, nullable: true })
  npwpLast4: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ name: 'rejection_reason', type: 'varchar', length: 500, nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'submitted_at', type: 'datetime', nullable: true })
  submittedAt: Date | null;

  // Admin yang memutuskan pengajuan (jejak audit)
  @Column({ name: 'verified_by', type: 'int', nullable: true })
  verifiedBy: number | null;

  @ManyToOne(() => Admin, { nullable: true })
  @JoinColumn({ name: 'verified_by' })
  verifier: Admin | null;

  @Column({ name: 'verified_at', type: 'datetime', nullable: true })
  verifiedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ name: 'users_id' }) // unik lewat relasi OneToOne
  usersId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'users_id' })
  user: User;

  @OneToMany(() => OrganizerDocument, (doc) => doc.organizer)
  documents: OrganizerDocument[];
}
