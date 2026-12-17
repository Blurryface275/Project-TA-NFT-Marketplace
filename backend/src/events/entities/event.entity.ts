import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { TicketCategory } from './ticket-category.entity';
import { Organizer } from '../../organizers/entities/organizer.entity';

// Status sinkronisasi event ke TicketContract (MySQL ditulis dulu, baru on-chain)
export enum EventChainStatus {
    PENDING = 'PENDING', // baris DB sudah ada, transaksi Sepolia sedang/akan dikirim
    ACTIVE = 'ACTIVE', // createEvent + semua addCategory sukses on-chain
    FAILED = 'FAILED', // salah satu transaksi gagal, bisa diulang via retry-chain
}

@Entity('events')
export class Event{
    @PrimaryGeneratedColumn()
    id: number;

    @Column({name:'on_chain_event_id', type: 'bigint', nullable: true})
    onChainEventId: string; // ID event di smart contract Sepolia (misal: 1)

    @Column({name: 'event_name', length: 255})
    eventName: string;

    @Column({ name: 'start_date', type: 'datetime'})
    startDate: Date;

    @Column({ name: 'venue_location', length: 255})
    venueLocation: string;

    @Column({
        type: 'enum',
        enum: [
            'seminar',
            'konser musik',
            'olahraga',
            'festival musik',
            'stand up comedy',
            'pameran berbayar'
        ],
    })
    category: string;

    @Column({ type: 'int'})
    capacity: number;

    @Column({ name: 'image_ipfs_cid', length: 255, nullable:true})
    imageIpfsCid: string; // URL / CID Gambar Banner Konser

    @Column({ name: 'organizers_id', type: 'int'})
    organizersId: number;

    // RESTRICT: organizer yang masih punya event tidak bisa dihapus, supaya tiket terjual tidak ikut hilang
    @ManyToOne(() => Organizer, { onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'organizers_id' })
    organizer: Organizer;

    // Relasi One-to-Many: 1 Event memiliki banyak kategori tiket
    @OneToMany(() => TicketCategory, (cat) => cat.event)
    ticketCategories: TicketCategory[];

    @Column({name: 'sale_start_time', type:'datetime', nullable: true})
    saleStartTime: Date | null;

    @Column({name: 'sale_end_time', type:'datetime', nullable: true})
    saleEndTime: Date | null;

    @Column({name: 'max_per_wallet', type: 'int', default: 1})
    maxPerWallet: number; // by default limitnya 1 tickets per user

    // default ACTIVE supaya event lama (sebelum kolom ini ada) tetap tampil
    @Column({name: 'chain_status', type: 'enum', enum: EventChainStatus, default: EventChainStatus.ACTIVE})
    chainStatus: EventChainStatus;

    // URI metadata ERC-721 (Pinata) yang dikirim ke createEvent, disimpan agar retry bisa mengirim ulang
    @Column({name: 'metadata_uri', type: 'varchar', length: 255, nullable: true})
    metadataUri: string | null;
}