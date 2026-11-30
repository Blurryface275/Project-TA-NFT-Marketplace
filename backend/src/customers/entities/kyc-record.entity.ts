import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { Customer } from './customer.entity';

// Data verifikasi KYC (Proposal batasan poin 10). Hanya hash NIK yang disimpan,
// NIK mentah dan foto KTP tidak pernah disimpan (UU PDP No. 27/2022, data minimization).
@Entity('kyc_records')
export class KycRecord {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'full_name', type: 'varchar', length: 255 })
  fullName: string;

  // HMAC-SHA256 NIK + pepper (bytes32 hex). Unik: 1 NIK = 1 akun
  @Column({ name: 'nik_hash', type: 'char', length: 66, unique: true })
  nikHash: string;

  // Diisi saat registerIdentity berhasil on-chain. null = belum aktivasi dompet
  @Column({ name: 'verified_at', type: 'datetime', nullable: true })
  verifiedAt: Date | null;

  @Column({ name: 'customers_id', unique: true })
  customersId: number;

  @OneToOne(() => Customer, (customer) => customer.kycRecord, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'customers_id' })
  customer: Customer;
}
