import { 
    Entity,
    PrimaryColumn,
    Column,
    ManyToOne,
    JoinColumn,
} from 'typeorm';
import { TicketCache } from './ticket-cache.entity';

export enum ResaleStatus {
    PENDING = 'PENDING', // Tercatat di MySQL, transaksi listTicket sedang dikirim ke Sepolia
    FAILED = 'FAILED', // Transaksi listTicket gagal on-chain; penjual bisa listing ulang
    ACTIVE = 'ACTIVE', // Terdaftar di pasar sekunder, siap dibeli
    CANCELLING = 'CANCELLING', // Pembatalan tercatat di MySQL, transaksi cancelListing sedang dikirim
    TRANSFERRING = 'TRANSFERRING', // Pembayaran resale sukses, transaksi executeResale sedang dikirim
    LOCKED = 'LOCKED', // Sedang dalam checkout Midtrans (reservasi 10 menit)
    SOLD = 'SOLD', // Pembayaran sukses & NFT sudah pindah tangan dan sudah dicatat secara on-chain
    CANCELLED = 'CANCELLED', // Dibatalkan oleh penjual
}

@Entity('resale_listings')
export class ResaleListing{
    @PrimaryColumn({ type: 'char', length: 36})
    id: string;

    @Column({ name: 'seller_wallet', type: 'char', length:42})
    sellerWallet: string;

    @Column({ name: 'locked_price', type: 'decimal', precision: 12, scale: 2})
    lockedPrice: number;

    @Column({
        name: 'status',
        type: 'enum',
        enum: ResaleStatus,
        default: ResaleStatus.ACTIVE,
    })
    status: ResaleStatus;

    @Column({name: 'listed_at', type: 'datetime'})
    listedAt: Date;

    @Column({ name: 'ticket_cache_token_id', type: 'int' })
    ticketCacheTokenId: number;

    @ManyToOne(() => TicketCache, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'ticket_cache_token_id', referencedColumnName: 'tokenId' })
    ticketCache: TicketCache;

    @Column({ name: 'buyer_wallet', type: 'char', length: 42, nullable: true })
    buyerWallet: string | null;

    @Column({
        name: 'admin_fee',
        type: 'decimal',
        precision: 12,
        scale: 2,
        nullable: true,
    })
    adminFee: number | null;
    
    @Column({
        name: 'buyer_midtrans_transaction_id',
        type: 'varchar',
        length: 100,
        nullable: true,
    })
    buyerMidtransTransactionId: string | null;

    // Potongan biaya admin dari sisi penjual (simulasi sandbox, tidak ada pencairan dana nyata)
    @Column({ name: 'seller_fee', type: 'decimal', precision: 12, scale: 2, nullable: true })
    sellerFee: number | null;

    // Dana bersih yang tercatat untuk penjual = lockedPrice - sellerFee
    @Column({ name: 'seller_proceeds', type: 'decimal', precision: 12, scale: 2, nullable: true })
    sellerProceeds: number | null;

    // Kapan penjual sudah melihat popup "tiket terjual"; null = belum dilihat
    @Column({ name: 'seller_notified_at', type: 'datetime', nullable: true })
    sellerNotifiedAt: Date | null;

    @Column({
        name: 'locked_until',
        type: 'datetime',
        nullable: true,
    })
    lockedUntil: Date | null;
}