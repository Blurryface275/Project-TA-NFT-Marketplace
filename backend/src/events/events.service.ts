import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { Event, EventChainStatus } from './entities/event.entity';
import { TicketCategory } from './entities/ticket-category.entity';
import { TicketCache } from '../tickets/entities/ticket-cache.entity';
import { CreateEventDto, TicketCategoryDto } from './dto/create-event.dto';
import { TICKET_CONTRACT_ABI } from '../tickets/ticket-abi';
import {
  buildCreateEventInput,
  buildEventMetadataPayload,
  formatPinataGatewayUri,
  normalizeOrganizerName,
  planPreMintBatches,
} from './event-chain.domain';

@Injectable()
export class EventsService {
  private publicClient;
  private walletClient;
  private account;
  private contractAddress: `0x${string}`;

  constructor(
    @InjectRepository(Event)
    private readonly eventRepository: Repository<Event>,
    @InjectRepository(TicketCategory)
    private readonly ticketCategoryRepository: Repository<TicketCategory>,
    @InjectRepository(TicketCache)
    private readonly ticketCacheRepository: Repository<TicketCache>,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    const RPC_URL = this.configService.get<string>('SEPOLIA_RPC_URL')!;
    const privateKey = this.configService.get<string>(
      'ADMIN_PRIVATE_KEY',
    ) as `0x${string}`;
    this.contractAddress = this.configService.get<string>(
      'TICKET_CONTRACT_ADDRESS',
    ) as `0x${string}`;

    this.account = privateKeyToAccount(privateKey);
    this.publicClient = createPublicClient({
      chain: sepolia,
      transport: http(RPC_URL),
    });
    this.walletClient = createWalletClient({
      account: this.account,
      chain: sepolia,
      transport: http(RPC_URL),
    });
  }

  private async uploadFileToPinata(
    blob: Blob,
    fileName: string,
  ): Promise<{ id: string | null; cid: string; uri: string }> {
    const pinataJwt = this.configService.get<string>('PINATA_JWT');
    if (!pinataJwt) {
      throw new InternalServerErrorException(
        'PINATA_JWT belum dikonfigurasi di backend/.env',
      );
    }

    const formData = new FormData();
    formData.append('file', blob, fileName);
    formData.append('network', 'public');
    formData.append('name', fileName);

    const res = await fetch('https://uploads.pinata.cloud/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pinataJwt}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new InternalServerErrorException(
        `Gagal upload ke Pinata (${res.status}): ${errBody}`,
      );
    }

    const json = (await res.json()) as { data?: { id?: string; cid?: string } };
    const cid = json?.data?.cid;
    if (!cid) {
      throw new InternalServerErrorException(
        'Response Pinata tidak menyertakan CID',
      );
    }

    const pinataGateway = this.configService.get<string>('PINATA_GATEWAY');

    return {
      id: json?.data?.id ?? null,
      cid,
      uri: formatPinataGatewayUri(cid, pinataGateway),
    };
  }

  private async unpinFromPinata(fileId: string | null): Promise<void> {
    const pinataJwt = this.configService.get<string>('PINATA_JWT');
    if (!fileId || !pinataJwt) return;

    await fetch(`https://api.pinata.cloud/v3/files/public/${fileId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${pinataJwt}`,
      },
    }).catch((err) => {
      console.warn(`[Pinata] Gagal unpin file ${fileId}:`, err);
    });
  }

  private async enrichWithTicketStats(evt: Event) {
    const totalQuota = (evt.ticketCategories || []).reduce(
      (sum, c) => sum + (Number(c.quota) || 0),
      0,
    );
    const soldTickets = await this.ticketCacheRepository.count({
      where: { eventsId: evt.id },
    });
    const usedTickets = await this.ticketCacheRepository.count({
      where: { eventsId: evt.id, used: 1 },
    });

    return {
      ...evt,
      totalQuota: totalQuota || evt.capacity || 0,
      soldTickets,
      usedTickets,
      checkInRate:
        soldTickets > 0 ? Math.round((usedTickets / soldTickets) * 100) : 0,
    };
  }

  private async getOrganizerById(orgId: number): Promise<{
    id: number;
    status?: string;
    organizationName: string;
  } | null> {
    const rows = await this.dataSource.query(
      'SELECT id, status, organization_name FROM organizers WHERE id = ? LIMIT 1',
      [orgId],
    );
    if (!rows || rows.length === 0) return null;
    return {
      id: Number(rows[0].id),
      status: rows[0].status,
      organizationName: normalizeOrganizerName(rows[0].organization_name),
    };
  }

  // Ambil seluruh event milik organizer tertentu beserta analitik kuota & check-in
  async findByOrganizer(organizersId: number) {
    const events = await this.eventRepository.find({
      where: { organizersId },
      relations: { ticketCategories: true },
      order: { startDate: 'ASC' },
    });

    return Promise.all(events.map((evt) => this.enrichWithTicketStats(evt)));
  }

  // Ambil seluruh event milik organizer berdasarkan users_id akun yang sedang login
  async findByUserId(userId: number) {
    const organizer = await this.dataSource.query(
      'SELECT id, organization_name FROM organizers WHERE users_id = ? LIMIT 1',
      [userId],
    );
    if (!organizer || organizer.length === 0) {
      return { organizer: null, events: [] };
    }
    const events = await this.findByOrganizer(organizer[0].id);
    return {
      organizer: {
        id: organizer[0].id,
        organizationName: organizer[0].organization_name,
      },
      events,
    };
  }

  // Method untuk mengambil seluruh event yang ada di tabel events
  async findAll() {
    // Katalog publik hanya menampilkan event yang sudah aktif on-chain
    return this.eventRepository.find({
      where: { chainStatus: EventChainStatus.ACTIVE },
      relations: { ticketCategories: true },
      order: { id: 'ASC' },
    });
  }

  // Ambil 1 event spesifik berdasarkan ID dan seluruh kategorinya
  async findOne(id: number, userId?: number) {
    const event = await this.eventRepository.findOne({
      where: { id },
      relations: { ticketCategories: true },
    });
    if (!event) {
      throw new NotFoundException(`Event dengan ID ${id} tidak ditemukan`);
    }

    if (userId !== undefined && !Number.isNaN(userId)) {
      const organizer = await this.dataSource.query(
        'SELECT id FROM organizers WHERE users_id = ? LIMIT 1',
        [userId],
      );
      if (
        !organizer ||
        organizer.length === 0 ||
        Number(event.organizersId) !== Number(organizer[0].id)
      ) {
        throw new ForbiddenException('Anda tidak memiliki akses ke event ini');
      }
    }

    return this.enrichWithTicketStats(event);
  }

  // Method untuk membuat event baru dan mendaftarkannya ke database serta smart contract Sepolia
  async create(dto: CreateEventDto, file?: Express.Multer.File) {
    console.log(
      '🎪 [EventsService] Memulai pembuatan event baru:',
      dto.eventName,
    );

    const orgId = Number(dto.organizersId);
    if (!orgId || Number.isNaN(orgId)) {
      throw new BadRequestException('organizersId wajib diisi');
    }
    const organizer = await this.getOrganizerById(orgId);
    if (!organizer) {
      throw new BadRequestException(
        `Organizer dengan ID ${orgId} tidak ditemukan`,
      );
    }
    // Hanya organizer yang sudah disetujui admin (dan tidak ditangguhkan) yang boleh membuat event
    if (organizer.status !== 'ACTIVE') {
      throw new ForbiddenException(
        'Organizer belum disetujui admin atau sedang ditangguhkan.',
      );
    }
    const organizerName = organizer.organizationName;

    // 1. Parsing & validasi kategori tiket sebelum upload Pinata / transaksi on-chain / DB
    let parsedCategories: TicketCategoryDto[] = [];
    if (typeof dto.ticketCategories === 'string') {
      try {
        const decoded: unknown = JSON.parse(dto.ticketCategories);
        if (!Array.isArray(decoded)) {
          throw new BadRequestException(
            'Format ticketCategories JSON harus berupa array',
          );
        }
        parsedCategories = decoded as TicketCategoryDto[];
      } catch (err: unknown) {
        if (err instanceof BadRequestException) {
          throw err;
        }
        throw new BadRequestException(
          'Format ticketCategories JSON tidak valid',
        );
      }
    } else if (Array.isArray(dto.ticketCategories)) {
      parsedCategories = dto.ticketCategories;
    } else if (
      dto.ticketCategories !== undefined &&
      dto.ticketCategories !== null
    ) {
      throw new BadRequestException(
        'Format ticketCategories harus berupa array atau JSON string array',
      );
    }

    if (parsedCategories.length === 0) {
      // Kategori standar jika user tidak mendefinisikan kategori khusus
      parsedCategories = [
        {
          name: 'General Admission',
          price: 100000,
          quota: Number(dto.capacity),
        },
      ];
    }

    for (const cat of parsedCategories) {
      const catName = typeof cat?.name === 'string' ? cat.name.trim() : '';
      const catPrice = Number(cat?.price);
      const catQuota = Number(cat?.quota);
      if (!catName) {
        throw new BadRequestException('Nama kategori tiket wajib diisi');
      }
      if (!Number.isFinite(catPrice) || Math.round(catPrice) < 1) {
        throw new BadRequestException(
          `Harga tiket kategori "${catName}" minimal 1`,
        );
      }
      if (!Number.isInteger(catQuota) || catQuota < 1) {
        throw new BadRequestException(
          `Kuota tiket kategori "${catName}" minimal 1`,
        );
      }
    }

    // 2. Validasi waktu event (wajib di masa depan sesuai guard smart contract TicketContract.sol)
    const startTimeMs = new Date(dto.startDate).getTime();
    if (Number.isNaN(startTimeMs)) {
      throw new BadRequestException('Format startDate tidak valid');
    }
    const eventTimestamp = BigInt(Math.floor(startTimeMs / 1000));
    const currentTimestamp = BigInt(Math.floor(Date.now() / 1000));
    if (eventTimestamp <= currentTimestamp) {
      throw new BadRequestException(
        'Waktu mulai event harus berada di masa depan agar memenuhi aturan konsistensi on-chain.',
      );
    }

    // validasi event sebelum disimpan
    if (
      dto.saleStartTime &&
      new Date(dto.saleStartTime) >= new Date(dto.startDate)
    )
      throw new BadRequestException(
        'Jam buka penjualan harus sebelum event dimulai',
      );

    const rawMaxPerWallet = dto.maxPerWallet as unknown;
    const maxPerWallet =
      rawMaxPerWallet !== undefined &&
      rawMaxPerWallet !== null &&
      rawMaxPerWallet !== ''
        ? Number(rawMaxPerWallet)
        : 1;
    if (!Number.isInteger(maxPerWallet) || maxPerWallet < 1) {
      throw new BadRequestException('Batas tiket per dompet minimal 1');
    }
    if (maxPerWallet > 1) {
      throw new BadRequestException('Batas tiket per dompet maksimal 1');
    }

    // 3. Upload gambar background & metadata JSON ERC-721 ke IPFS Pinata
    const pinIdsToCleanup: string[] = [];
    let imageIpfsCid = dto.imageIpfsCid || null;
    if (file) {
      const imgPin = await this.uploadFileToPinata(
        new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
        `ticket-bg-${Date.now()}-${file.originalname}`,
      );
      imageIpfsCid = imgPin.uri;
      if (imgPin.id) pinIdsToCleanup.push(imgPin.id);
      console.log(
        '📸 [EventsService] Banner terunggah ke IPFS Pinata:',
        imageIpfsCid,
      );
    } else if (!imageIpfsCid) {
      imageIpfsCid =
        'https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?auto=format&fit=crop&w=1200&q=80';
    }

    let eventMetadataUri = imageIpfsCid;
    if (file || this.configService.get<string>('PINATA_JWT')) {
      const metadataBlob = new Blob(
        [
          JSON.stringify(
            buildEventMetadataPayload({
              eventName: dto.eventName,
              venueLocation: dto.venueLocation,
              image: imageIpfsCid,
              category: dto.category,
              startDateIso: dto.startDate,
              organizerName,
            }),
          ),
        ],
        { type: 'application/json' },
      );
      const metaPin = await this.uploadFileToPinata(
        metadataBlob,
        `event-meta-${Date.now()}.json`,
      );
      eventMetadataUri = metaPin.uri;
      if (metaPin.id) pinIdsToCleanup.push(metaPin.id);
    }

    // 4. Alokasi on_chain_event_id & category id. Baris PENDING/FAILED ikut dihitung MAX,
    //    jadi ID yang pernah dipakai on-chain tidak akan dialokasikan ulang.
    const maxOnChainQuery = await this.eventRepository
      .createQueryBuilder('e')
      .select('MAX(CAST(e.onChainEventId AS UNSIGNED))', 'max')
      .getRawOne();
    const nextOnChainEventId = (Number(maxOnChainQuery?.max) || 0) + 1;
    console.log(
      `🔢 [EventsService] on_chain_event_id baru yang dialokasikan: #${nextOnChainEventId}`,
    );

    const maxCatQuery = await this.ticketCategoryRepository
      .createQueryBuilder('c')
      .select('MAX(CAST(c.id AS UNSIGNED))', 'max')
      .getRawOne();
    let nextCatId = (Number(maxCatQuery?.max) || 0) + 1;

    // 5. Simpan Event (status PENDING) & TicketCategory ke MySQL TERLEBIH DAHULU (aturan: MySQL dulu, baru chain)
    //    Pin Pinata hanya dibersihkan bila DB gagal; bila chain gagal, metadata tetap dipakai retry.
    const { savedEvent, savedCategories } = await this.dataSource
      .transaction(async (manager) => {
        const newEvent = this.eventRepository.create({
          onChainEventId: String(nextOnChainEventId),
          eventName: dto.eventName,
          startDate: new Date(dto.startDate),
          venueLocation: dto.venueLocation,
          category: dto.category,
          capacity: Number(dto.capacity),
          imageIpfsCid: imageIpfsCid,
          maxPerWallet,
          organizersId: orgId,
          saleStartTime: dto.saleStartTime ? new Date(dto.saleStartTime) : null,
          saleEndTime: dto.saleEndTime ? new Date(dto.saleEndTime) : null,
          chainStatus: EventChainStatus.PENDING,
          metadataUri: eventMetadataUri,
        });

        const persistedEvent = await manager.save(newEvent);
        console.log(
          `💾 [EventsService] Event PENDING tersimpan di MySQL ID #${persistedEvent.id}`,
        );

        const persistedCategories: TicketCategory[] = [];
        for (const cat of parsedCategories) {
          const categoryRecord = this.ticketCategoryRepository.create({
            id: String(nextCatId++),
            name: cat.name.trim(),
            price: Number(cat.price),
            quota: Number(cat.quota),
            eventsId: persistedEvent.id,
          });
          const savedCat = await manager.save(categoryRecord);
          persistedCategories.push(savedCat);
        }
        console.log(
          `💾 [EventsService] ${persistedCategories.length} kategori tiket tersimpan di MySQL`,
        );

        return {
          savedEvent: persistedEvent,
          savedCategories: persistedCategories,
        };
      })
      .catch(async (dbErr: unknown) => {
        await Promise.all(
          pinIdsToCleanup.map((id) => this.unpinFromPinata(id)),
        );
        throw dbErr;
      });

    // 6. Daftarkan Event & Kategori ke Smart Contract Sepolia, lalu finalisasi status di MySQL
    const blockchain = await this.syncEventToChain(
      savedEvent,
      savedCategories,
      organizerName,
    );
    savedEvent.chainStatus = EventChainStatus.ACTIVE;

    return {
      success: true,
      message:
        'Event dan seluruh kategori berhasil terdaftar di database MySQL dan blockchain Sepolia!',
      event: savedEvent,
      categories: savedCategories,
      blockchain,
    };
  }

  // Ulangi pendaftaran on-chain untuk event berstatus FAILED/PENDING.
  // Aman diulang: langkah yang sudah sukses on-chain dilewati (EventAlreadyExists / CategoryAlreadyExist).
  async retryChainSync(id: number) {
    const event = await this.eventRepository.findOne({
      where: { id },
      relations: { ticketCategories: true },
    });
    if (!event) {
      throw new NotFoundException(`Event dengan ID ${id} tidak ditemukan`);
    }
    if (event.chainStatus === EventChainStatus.ACTIVE) {
      return {
        success: true,
        message: 'Event sudah aktif on-chain, tidak ada yang perlu diulang.',
        event,
      };
    }

    const organizer = await this.getOrganizerById(Number(event.organizersId));
    const organizerName = organizer?.organizationName ?? 'Organizer';

    const blockchain = await this.syncEventToChain(
      event,
      event.ticketCategories || [],
      organizerName,
    );
    event.chainStatus = EventChainStatus.ACTIVE;
    return {
      success: true,
      message: 'Event berhasil disinkronkan ulang ke blockchain Sepolia!',
      event,
      blockchain,
    };
  }

  // Kirim createEvent + addCategory + preMint bertahap, lalu set chain_status ACTIVE (sukses) atau FAILED (gagal).
  private async syncEventToChain(
    event: Event,
    categories: TicketCategory[],
    organizerName: string,
  ) {
    const onChainEventId = BigInt(event.onChainEventId);
    let createEventTx: `0x${string}` | null = null;
    let createBlockNumber: string | null = null;
    const categoriesTx: {
      categoryId: string;
      name: string;
      txHash: string | null;
      blockNumber: string | null;
      preMintTxHashes: string[];
    }[] = [];

    try {
      console.log(
        `⛓️ [EventsService] Mengirim createEvent #${onChainEventId} ke Sepolia (${this.contractAddress})...`,
      );
      try {
        createEventTx = await this.walletClient.writeContract({
          address: this.contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'createEvent',
          args: [
            buildCreateEventInput({
              onChainEventId,
              organizerWallet: this.account.address,
              organizerId: event.organizersId,
              organizerName,
              eventName: event.eventName,
              venueLocation: event.venueLocation,
              startDate: event.startDate,
              maxPerWallet: event.maxPerWallet,
              eventURI: event.metadataUri || event.imageIpfsCid || '',
            }),
          ],
        });
      } catch (err) {
        // Event sudah ada dari percobaan sebelumnya -> lanjut ke kategori
        if (!this.isContractRevert(err, 'EventAlreadyExists')) throw err;
        console.log(
          `↩️ [EventsService] Event #${onChainEventId} sudah ada on-chain, lanjut ke kategori`,
        );
      }

      if (createEventTx) {
        const createReceipt = await this.publicClient.waitForTransactionReceipt(
          {
            hash: createEventTx,
          },
        );
        if (createReceipt.status !== 'success') {
          throw new Error(
            `Transaksi createEvent reverted di Sepolia (tx: ${createEventTx})`,
          );
        }
        createBlockNumber = createReceipt.blockNumber.toString();
      }

      // Event reguler tidak punya jam buka: catat waktu sekarang ke MySQL dulu, lalu kirim nilai yang sama ke chain.
      // Dibulatkan ke detik karena kolom datetime dan uint64 di kontrak tidak menyimpan milidetik.
      if (!event.saleStartTime) {
        event.saleStartTime = new Date(Math.floor(Date.now() / 1000) * 1000);
        await this.eventRepository.update(event.id, {
          saleStartTime: event.saleStartTime,
        });
      }
      const saleStartDate = new Date(event.saleStartTime);
      const saleTx = await this.walletClient.writeContract({
        address: this.contractAddress,
        abi: TICKET_CONTRACT_ABI,
        functionName: 'setSaleStartTime',
        args: [
          onChainEventId,
          BigInt(Math.floor(saleStartDate.getTime() / 1000)),
        ],
      });
      const saleReceipt = await this.publicClient.waitForTransactionReceipt({
        hash: saleTx,
      });
      if (saleReceipt.status !== 'success') {
        throw new Error(
          `Transaksi setSaleStartTime ${onChainEventId} error. Cek lagi! (tx: ${saleTx})`,
        );
      }

      for (const cat of categories) {
        let catTxHash: `0x${string}` | null = null;
        try {
          catTxHash = await this.walletClient.writeContract({
            address: this.contractAddress,
            abi: TICKET_CONTRACT_ABI,
            functionName: 'addCategory',
            args: [
              onChainEventId,
              BigInt(cat.id),
              cat.name,
              BigInt(Math.round(Number(cat.price))),
              Number(cat.quota),
            ],
          });
        } catch (err) {
          if (!this.isContractRevert(err, 'CategoryAlreadyExist')) throw err;
        }

        let blockNumber: string | null = null;
        if (catTxHash) {
          const catReceipt = await this.publicClient.waitForTransactionReceipt({
            hash: catTxHash,
          });
          if (catReceipt.status !== 'success') {
            throw new Error(
              `Transaksi addCategory #${cat.id} (${cat.name}) reverted di Sepolia (tx: ${catTxHash})`,
            );
          }
          blockNumber = catReceipt.blockNumber.toString();
        }

        let alreadyPreMinted = 0;
        if (catTxHash === null) {
          const onChainCat = await this.publicClient.readContract({
            address: this.contractAddress,
            abi: TICKET_CONTRACT_ABI,
            functionName: 'getCategory',
            args: [onChainEventId, BigInt(cat.id)],
          });
          alreadyPreMinted = Number(onChainCat.preMinted);
        }

        const preMintTxHashes: string[] = [];
        for (const batchCount of planPreMintBatches(
          Number(cat.quota),
          alreadyPreMinted,
        )) {
          const preMintTx = await this.walletClient.writeContract({
            address: this.contractAddress,
            abi: TICKET_CONTRACT_ABI,
            functionName: 'preMint',
            args: [onChainEventId, BigInt(cat.id), batchCount],
          });
          const preMintReceipt =
            await this.publicClient.waitForTransactionReceipt({
              hash: preMintTx,
            });
          if (preMintReceipt.status !== 'success') {
            throw new Error(
              `Transaksi preMint #${cat.id} (${cat.name}) reverted di Sepolia (tx: ${preMintTx})`,
            );
          }
          preMintTxHashes.push(preMintTx);
        }

        categoriesTx.push({
          categoryId: cat.id,
          name: cat.name,
          txHash: catTxHash,
          blockNumber,
          preMintTxHashes,
        });
      }
     
    } catch (chainErr: unknown) {
      await this.eventRepository.update(event.id, {
        chainStatus: EventChainStatus.FAILED,
      });
      const errMsg =
        (chainErr as { shortMessage?: string; message?: string })
          ?.shortMessage ||
        (chainErr instanceof Error ? chainErr.message : String(chainErr));
      console.error(
        `❌ [EventsService] Sinkronisasi Sepolia event #${event.id} gagal:`,
        errMsg,
      );
      throw new InternalServerErrorException(
        `Event #${event.id} tersimpan dengan status FAILED karena pendaftaran ke blockchain Sepolia gagal: ${errMsg}. Ulangi lewat POST /api/events/${event.id}/retry-chain.`,
      );
    }

    await this.eventRepository.update(event.id, {
      chainStatus: EventChainStatus.ACTIVE,
    });
    console.log(
      `✅ [EventsService] Event #${event.id} ACTIVE on-chain (event on-chain #${onChainEventId})`,
    );

    return {
      onChainEventId: Number(onChainEventId),
      contractAddress: this.contractAddress,
      createEventTx,
      createBlockNumber,
      categoriesTx,
    };
  }

  // true jika error viem berasal dari revert custom error `errorName` di TicketContract
  private isContractRevert(err: unknown, errorName: string): boolean {
    if (!(err instanceof BaseError)) return false;
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    return (
      revert instanceof ContractFunctionRevertedError &&
      revert.data?.errorName === errorName
    );
  }
}
