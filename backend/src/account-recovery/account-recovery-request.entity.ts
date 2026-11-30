import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Customer } from '../customers/entities/customer.entity';

export enum RecoveryStatus {
  PENDING = 'PENDING', // menunggu keputusan admin
  APPROVED = 'APPROVED', // passkey lama sudah dicabut, pengguna perlu mendaftarkan passkey baru
  REJECTED = 'REJECTED', // ditolak admin atau NIK tidak cocok
  COMPLETED = 'COMPLETED', // passkey baru sudah terdaftar
}

// Permintaan "Hubungi admin" saat pengguna kehilangan passkey (HP hilang / ganti perangkat).
// Alamat dompet tetap sama: dompet tidak pernah di-deploy dan semua transaksi dikirim wallet admin,
// jadi yang diganti cukup kunci publik passkey yang dipakai backend untuk memverifikasi QR tiket.
@Entity('account_recovery_requests')
export class AccountRecoveryRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'customers_id' })
  customersId: number;

  @Column({ type: 'varchar', length: 500 })
  reason: string;

  // Hasil pencocokan HMAC NIK yang diketik pengguna dengan kyc_records.nik_hash
  @Column({ name: 'nik_matched', default: false })
  nikMatched: boolean;

  @Column({
    type: 'enum',
    enum: RecoveryStatus,
    default: RecoveryStatus.PENDING,
  })
  status: RecoveryStatus;

  @Column({ name: 'reviewed_by', type: 'int', nullable: true })
  reviewedBy: number | null; // admins.id

  @Column({ name: 'review_note', type: 'varchar', length: 255, nullable: true })
  reviewNote: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ name: 'reviewed_at', type: 'datetime', nullable: true })
  reviewedAt: Date | null;

  @ManyToOne(() => Customer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customers_id' })
  customer: Customer;
}
