import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { PasskeyCredential } from '../../auth/entities/passkey-credential.entity';

export enum IdentityStatus {
  PENDING = 'PENDING', // wallet & passkey tersimpan di MySQL, registerIdentity sedang dikirim
  ACTIVE = 'ACTIVE', // hash NIK sudah terdaftar on-chain
  FAILED = 'FAILED', // registerIdentity gagal, aktivasi dibatalkan (wallet & passkey dihapus)
}

@Entity('customers')
export class Customer {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({
    type: 'varchar',
    name: 'wallet_address',
    length: 42,
    nullable: true,
    unique: true,
  })
  walletAddress: string | null; // Alamat smart account ERC-4337 (bisa null sebelum aktivasi)

  @Column({
    type: 'varchar',
    name: 'nik_hash',
    length: 66,
    nullable: true,
    unique: true,
  })
  nikHash: string | null; // Hash HMAC256 NIK KTP (UU PDP Compliance, tanpa simpan NIK mentah)

  // Status pendaftaran hash NIK on-chain (registerIdentity). null = belum aktivasi dompet
  @Column({
    name: 'identity_status',
    type: 'enum',
    enum: IdentityStatus,
    nullable: true,
  })
  identityStatus: IdentityStatus | null;

  @Column({ name: 'users_id' })
  usersId: number;

  // Relasi ke User
  @OneToOne(() => User, (user) => user.customer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'users_id' })
  user: User;

  // Relasi 1 customer bisa punya passkey credential
  @OneToMany(
    () => PasskeyCredential,
    (credential: PasskeyCredential) => credential.customer,
  )
  passkeyCredentials: PasskeyCredential[];
}
