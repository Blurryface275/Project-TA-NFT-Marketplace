import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Organizer } from './organizer.entity';

export enum OrganizerDocType {
  AKTA = 'AKTA',
  NPWP = 'NPWP',
  KTP = 'KTP',
}

// Dokumen legal sementara. Baris dan file dihapus setelah admin memutuskan (minimisasi data, UU PDP).
@Entity('organizer_documents')
export class OrganizerDocument {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'organizers_id' })
  organizersId: number;

  @ManyToOne(() => Organizer, (o) => o.documents, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organizers_id' })
  organizer: Organizer;

  @Column({ name: 'doc_type', type: 'enum', enum: OrganizerDocType })
  docType: OrganizerDocType;

  // Nama file acak (UUID) di folder privat, bukan nama asli dari pengguna
  @Column({ name: 'file_path', length: 100 })
  filePath: string;

  @Column({ name: 'original_name', length: 255 })
  originalName: string;

  @Column({ name: 'mime_type', length: 50 })
  mimeType: string;

  @Column({ type: 'int' })
  size: number;
}
