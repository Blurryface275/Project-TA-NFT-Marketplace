import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum NotificationType {
  PURCHASE_SUCCESS = 'PURCHASE_SUCCESS', // tiket reguler berhasil dicetak
  PURCHASE_FAILED = 'PURCHASE_FAILED', // pembayaran batal / kedaluwarsa / ditolak
  PURCHASE_REFUNDED = 'PURCHASE_REFUNDED', // sudah bayar tapi tiket gagal diberikan, dana dikembalikan
  RESALE_LISTED = 'RESALE_LISTED', // tiket penjual tampil di pasar sekunder
  RESALE_CANCELLED = 'RESALE_CANCELLED', // penjual membatalkan listing
  RESALE_SOLD = 'RESALE_SOLD', // tiket penjual terjual
  RESALE_PURCHASED = 'RESALE_PURCHASED', // pembeli resale menerima tiket
  RESALE_PURCHASE_FAILED = 'RESALE_PURCHASE_FAILED', // pembelian resale gagal / batal
  TICKET_USED = 'TICKET_USED', // tiket dipindai di gerbang (markUsed)
  ORGANIZER_APPROVED = 'ORGANIZER_APPROVED',
  ORGANIZER_REJECTED = 'ORGANIZER_REJECTED',
  ACCOUNT_RECOVERY_APPROVED = 'ACCOUNT_RECOVERY_APPROVED', // passkey lama dicabut, daftar passkey baru
  ACCOUNT_RECOVERY_REJECTED = 'ACCOUNT_RECOVERY_REJECTED',
}

@Entity('notifications')
// Webhook Midtrans bisa datang dua kali: kombinasi ini mencegah notifikasi dobel
@Unique('uq_notification_ref', ['usersId', 'type', 'referenceId'])
@Index('idx_notification_inbox', ['usersId', 'isRead', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'users_id' })
  usersId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'users_id' })
  user: User;

  @Column({ type: 'enum', enum: NotificationType })
  type: NotificationType;

  @Column({ length: 150 })
  title: string;

  @Column({ type: 'varchar', length: 500 })
  message: string;

  // Halaman tujuan saat notifikasi diklik, misalnya /dashboard/tickets
  @Column({ type: 'varchar', length: 255, nullable: true })
  link: string | null;

  // orderId / listingId / tokenId / organizerId sumber notifikasi
  @Column({ name: 'reference_id', type: 'varchar', length: 64, nullable: true })
  referenceId: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @Column({ name: 'read_at', type: 'datetime', nullable: true })
  readAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
