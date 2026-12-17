import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicClient, createWalletClient, http, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { TICKET_CONTRACT_ABI } from './ticket-abi';
import { MARKETPLACE_CONTRACT_ABI } from './marketplace-abi';
import { hashNik } from '../common/nik-hash';
import { sepolia } from 'viem/chains';
import { MintTicketDto } from './dto/mint-ticket.dto';
import { EventsService } from '../events/events.service';
import { CreateSnapDto } from './dto/create-snap.dto';
import { DualScanVerifyDto } from './dto/dual-scan-verify.dto';
import { InjectRepository } from '@nestjs/typeorm';
import {
  EntityManager,
  Repository,
  MoreThan,
  LessThan,
  In,
  IsNull,
} from 'typeorm';
import { Order, OrderStatus } from './entities/order.entity';
import { Customer } from '../customers/entities/customer.entity';
import * as crypto from 'crypto';
import { parseEventLogs } from 'viem';
import { ResaleListing, ResaleStatus } from './entities/resale-listing.entity';
import { TicketCache } from './entities/ticket-cache.entity';
import { TicketCategory } from '../events/entities/ticket-category.entity';
import { EventChainStatus } from '../events/entities/event.entity';
import { MailService, PurchaseReceipt } from '../auth/mail.service';
import { PasskeyCredential } from '../auth/entities/passkey-credential.entity';
import {
  NotificationInput,
  NotificationsService,
} from '../notifications/notifications.service';
import { NotificationType } from '../notifications/entities/notification.entity';
import { NfcService } from '../nfc/nfc.service';
import {
  buildNfcHceText,
  buildNfcTagText,
  computeNfcHceProof,
  computeNfcProof,
  generateHceTagId,
  NfcTicketPayload,
  normalizeTagUid,
  parseAndVerifyNfcTicketText,
} from '../nfc/nfc-payload';

// Batas waktu loket pembayaran Snap Midtrans (dikirim sebagai `expiry`).
const PAYMENT_EXPIRY_MINUTES = 10;
// Reservasi di DB dibuat lebih panjang 2 menit dari expiry Snap, karena token Snap
// dibuat beberapa detik SETELAH createdAt/lockedUntil diset. Jadi loket Midtrans
// selalu tutup lebih dulu sebelum kuota/listing dilepas ke pembeli lain.
const RESERVATION_TTL_MS = (PAYMENT_EXPIRY_MINUTES + 2) * 60 * 1000;

const PAYMENT_CANCELLED_MESSAGE =
  'Pembayaran dibatalkan atau kedaluwarsa. Tidak ada dana yang diterima.';

// Biaya admin (Rp5.000 + 2,5%) per transaksi: pembelian reguler, pembeli resale, dan penjual resale
const getAdminFee = (price: number) => 5000 + Math.round(price * 0.025);

@Injectable()
export class TicketsService {
  private publicClient;
  private walletClient;
  private account;
  private contractAddress: `0x${string}`;
  private marketplaceAddress: `0x${string}`;
  private readonly ticketLocks = new Map<number, Promise<void>>();
  private failedResaleOrders = new Map<
    string,
    {
      status: 'refunded' | 'failed' | 'cancelled';
      message: string;
      amount: number;
    }
  >();

  private readonly pendingNfcWriteQueue = new Map<
    number,
    Array<{
      tokenId: number;
      eventName: string | null;
      categoryName: string | null;
      ownerName: string | null;
      queuedAt: string;
    }>
  >();

  constructor(
    private configService: ConfigService,
    private eventsService: EventsService,
    @InjectRepository(Order)
    private orderRepository: Repository<Order>,
    @InjectRepository(TicketCache)
    private ticketCacheRepository: Repository<TicketCache>,
    @InjectRepository(ResaleListing)
    private resaleListingRepository: Repository<ResaleListing>,
    @InjectRepository(Customer)
    private customerRepository: Repository<Customer>,
    @InjectRepository(PasskeyCredential)
    private passkeyCredentialRepository: Repository<PasskeyCredential>,
    @Optional()
    private readonly mailService?: MailService,
    @Optional()
    private readonly notificationsService?: NotificationsService,
    @Optional()
    private readonly nfcService?: NfcService,
  ) {
    // Ambil konfigurasi dari backend/.env via NestJS ConfigService
    const RPC_URL = this.configService.get<string>('SEPOLIA_RPC_URL')!;
    const privateKey = this.configService.get<string>(
      'ADMIN_PRIVATE_KEY',
    ) as `0x${string}`;
    this.contractAddress = this.configService.get<string>(
      'TICKET_CONTRACT_ADDRESS',
    ) as `0x${string}`;
    this.marketplaceAddress = this.configService.get<string>(
      'MARKETPLACE_CONTRACT_ADDRESS',
    ) as `0x${string}`;

    // Buat dompet admin
    this.account = privateKeyToAccount(privateKey);

    // Buat Public Client untuk memantau jaringan Sepolia
    // Kenapa harus ada ini? Biar bisa baca event yang muncul di blockchain (walaupun transaksi dikirim via Wallet Client)
    this.publicClient = createPublicClient({
      chain: sepolia,
      transport: http(RPC_URL),
    });

    // Buat Wallet Client untuk mengirim transaksi atas nama admin
    // Client ini adalah "tangan" yang akan mentransfer token ke user
    this.walletClient = createWalletClient({
      account: this.account,
      chain: sepolia,
      transport: http(RPC_URL),
    });
  }

  // Kabari pemilik tiket saat ini (dicari dari ticket_cache), dipakai setelah markUsed sukses.
  // Tidak di-await: kegagalan notifikasi tidak boleh mengubah hasil scan gerbang.
  private notifyTicketOwner(tokenId: number, input: NotificationInput): void {
    const notifications = this.notificationsService;
    if (!notifications) return;
    void this.ticketCacheRepository
      .findOne({ where: { tokenId } })
      .then((ticket) => {
        if (ticket?.ownerWallet) {
          notifications.notify({ wallet: ticket.ownerWallet }, input);
        }
      })
      .catch((err) =>
        console.error('[TicketsService] Gagal mencari pemilik tiket:', err),
      );
  }

  private ticketUsedNotification(tokenId: number): NotificationInput {
    return {
      type: NotificationType.TICKET_USED,
      title: 'Tiket sudah dipakai masuk',
      message: `Tiket #${tokenId} berhasil diverifikasi di gerbang dan sekarang berstatus terpakai.`,
      link: '/dashboard/tickets',
      referenceId: tokenId,
    };
  }

  // Order reguler batal / kedaluwarsa / ditolak sebelum dibayar. FAILED khusus refund yang gagal.
  // Hanya dari PENDING, supaya kabar terlambat tidak menimpa order yang sudah dibayar.
  private async cancelUnpaidOrder(
    order: Order,
    transactionId?: string | null,
  ): Promise<void> {
    const result = await this.orderRepository.update(
      { id: order.id, status: OrderStatus.PENDING },
      {
        status: OrderStatus.CANCELLED,
        midtransTransactionId:
          transactionId || order.midtransTransactionId || null,
      },
    );
    if (!result.affected) return;
    order.status = OrderStatus.CANCELLED;
    this.notificationsService?.notify(
      { customerId: order.customersId },
      {
        type: NotificationType.PURCHASE_FAILED,
        title: 'Pesanan dibatalkan',
        message: `Pesanan ${order.id.slice(0, 8)} tidak diproses karena pembayaran batal atau kedaluwarsa. Kuota tiket sudah dilepas.`,
        link: '/dashboard/orders',
        referenceId: order.id,
      },
    );
  }

  private async executeWithRetry<T>(
    fn: () => Promise<T>,
    maxRetries = 2,
    delayMs = 2000,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }
    throw lastError;
  }

  // jika ada error, viem tidak langsung kirim error tx revert. melainkan kembalikan status "revert"
  // Helper ini memaksa revert menjadi error supaya MySQL tidak mencatat sukses palsu.
  private async waitForSuccess(hash: `0x${string}`) {
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') {
      throw new InternalServerErrorException(
        `Transaksi ${hash} revert di blockchain`,
      );
    }

    return receipt;
  }

  // Satu pintu ke API Midtrans (Basic Auth + header JSON). body ada -> POST, tanpa body -> GET.
  private midtransRequest(url: string, body?: unknown): Promise<Response> {
    const serverKey = this.configService.get<string>('MIDTRANS_SERVER_KEY');
    if (!serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY tidak ditemukan di environment');
    }
    return fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  }

  private async refundMidtransTransaction(
    orderId: string,
    amount: number,
    reason: string,
  ): Promise<{ refunded: boolean; detail: string }> {
    try {
      const response = await this.midtransRequest(
        `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderId)}/refund`,
        {
          refund_key: `REFUND-${orderId}`,
          amount: Math.round(amount),
          reason,
        },
      );

      const data = await response.json().catch(() => ({}) as any);
      if (
        !response.ok ||
        (data?.status_code && !String(data.status_code).startsWith('2'))
      ) {
        return {
          refunded: false,
          detail: data?.status_message || `Midtrans HTTP ${response.status}`,
        };
      }

      return {
        refunded: true,
        detail: data?.status_message || 'Refund otomatis Midtrans berhasil',
      };
    } catch (err: any) {
      return {
        refunded: false,
        detail: err?.message || 'Gagal menghubungi API refund Midtrans',
      };
    }
  }

  private async withTicketLock<T>(
    tokenId: number,
    fn: () => Promise<T>,
  ): Promise<T> {
    const prev = this.ticketLocks.get(tokenId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.ticketLocks.set(tokenId, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.ticketLocks.get(tokenId) === chained) {
        this.ticketLocks.delete(tokenId);
      }
    }
  }

  private async assertWalletEligibleForEvent(
    manager: EntityManager,
    walletLower: string,
    customerId: number,
    eventId: number,
  ): Promise<void> {
    const ownedCount = await manager
      .createQueryBuilder(TicketCache, 'tc')
      .where('LOWER(tc.ownerWallet) = :walletLower', { walletLower })
      .andWhere('tc.eventsId = :eventId', { eventId })
      .getCount();

    if (ownedCount > 0) {
      throw new BadRequestException(
        'Batas tiket anda sudah terpenuhi: 1 dompet maksimal hanya dapat memiliki 1 tiket untuk event ini.',
      );
    }

    const reservationCutoff = new Date(Date.now() - RESERVATION_TTL_MS);
    const activeOrderCount = await manager
      .createQueryBuilder(Order, 'o')
      .innerJoin('o.ticketCategory', 'cat')
      .leftJoin(TicketCache, 'tc', 'tc.ordersId = o.id')
      .where('o.customersId = :customerId', { customerId })
      .andWhere('cat.eventsId = :eventId', { eventId })
      .andWhere(
        '((o.status = :pendingStatus AND o.createdAt > :reservationCutoff) OR o.status = :mintingStatus OR (o.status = :paidStatus AND tc.tokenId IS NULL))',
        {
          pendingStatus: OrderStatus.PENDING,
          reservationCutoff,
          mintingStatus: OrderStatus.MINTING,
          paidStatus: OrderStatus.PAID,
        },
      )
      .getCount();

    if (activeOrderCount > 0) {
      throw new BadRequestException(
        'Anda sudah memiliki pesanan aktif atau tiket yang sedang diproses untuk event ini.',
      );
    }

    const now = new Date();
    const activeResaleLockCount = await manager
      .createQueryBuilder(ResaleListing, 'rl')
      .innerJoin('rl.ticketCache', 'tc')
      .where('LOWER(rl.buyerWallet) = :walletLower', { walletLower })
      .andWhere(
        '(rl.status = :transferringStatus OR (rl.status = :lockedStatus AND rl.lockedUntil > :now))',
        {
          transferringStatus: ResaleStatus.TRANSFERRING,
          lockedStatus: ResaleStatus.LOCKED,
          now,
        },
      )
      .andWhere('tc.eventsId = :eventId', { eventId })
      .getCount();

    if (activeResaleLockCount > 0) {
      throw new BadRequestException(
        'Anda sedang memiliki reservasi pembelian resale aktif untuk event ini.',
      );
    }
  }

  async mintTicket(
    dto: MintTicketDto,
    onTxSent?: (hash: `0x${string}`) => Promise<unknown>,
  ) {
    const qty = 1; // pembatasan 1 tiket untuk 1 wallet

    console.log(
      `[TicketsService] Memproses pencetakan ${qty} tiket untuk dompet: ${dto.walletAddress}`,
    );

    // Nonce anti-replay
    const nonce = BigInt('0x' + crypto.randomBytes(32).toString('hex'));

    // Domain separator EIP-712
    const domain = {
      name: 'NFTix',
      version: '1',
      chainId: 11155111,
      verifyingContract: this.contractAddress,
    } as const;

    // Tipe struktur data EIP-712
    const types = {
      MintAuth: [
        { name: 'to', type: 'address' },
        { name: 'eventId', type: 'uint256' },
        { name: 'categoryId', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
      ],
    } as const;

    // Message EIP-712
    const message = {
      to: dto.walletAddress as `0x${string}`,
      eventId: BigInt(dto.eventId),
      categoryId: BigInt(dto.categoryId),
      nonce: nonce,
    } as const;

    // Pembuatan signature untuk EIP-712
    const signature = await this.account.signTypedData({
      domain,
      types,
      primaryType: 'MintAuth',
      message,
    });

    // Panggil fungsi MintTicket pada Smart Contract
    // Smart contract akan melakukan verifikasi: address signature valid, nonce belum pernah dipakai
    console.log(`[TicketsService] Mengirim transaksi mintTicket ke Sepolia...`);
    const hash = await this.walletClient.writeContract({
      address: this.contractAddress,
      abi: TICKET_CONTRACT_ABI,
      functionName: 'mintTicket',
      args: [
        dto.walletAddress as `0x${string}`,
        BigInt(dto.eventId),
        BigInt(dto.categoryId),
        nonce,
        signature,
      ],
    });
    // Catat txHash ke MySQL sebelum menunggu receipt (jejak kalau proses terputus)
    if (onTxSent) await onTxSent(hash);

    // // Tunggu kofirmasi blok & ekstrak tokenId dari event TIcketMinted
    // const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    // const logs = parseEventLogs({
    //   abi: TICKET_CONTRACT_ABI,
    //   eventName: 'TicketMinted',
    //   logs: receipt.logs,
    // });

    const receipt = await this.waitForSuccess(hash);
    return {
      success: true,
      recipient: dto.walletAddress,
      ...this.readMintReceipt(hash, receipt.logs),
    };
  }

  // Ambil nomor tiket & kursi dari log TicketMinted
  private readMintReceipt(
    hash: `0x${string}`,
    receiptLogs: Parameters<typeof parseEventLogs>[0]['logs'],
  ) {
    const logs = parseEventLogs({
      abi: TICKET_CONTRACT_ABI,
      eventName: 'TicketMinted',
      logs: receiptLogs,
    });
    if (!logs[0]?.args?.tokenId) {
      throw new InternalServerErrorException(
        `Event TicketMinted tidak ditemukan di tx ${hash}`,
      );
    }
    return {
      txHash: hash,
      tokenId: Number(logs[0].args.tokenId),
      seatNumber: logs[0].args.seatNumber
        ? Number(logs[0].args.seatNumber)
        : null,
    };
  }

  async redeemTicket(tokenId: number, walletAddress: string) {
    return this.withTicketLock(tokenId, () =>
      this.redeemTicketLocked(tokenId, walletAddress),
    );
  }

  private async redeemTicketLocked(tokenId: number, walletAddress: string) {
    try {
      await this.assertNotOnResale(tokenId);

      console.log(
        ' [TicketsService] Redeem tiket dengan ID: ' +
          tokenId +
          ' oleh wallet: ' +
          walletAddress,
      );

      const ticket = await this.getTicket(tokenId);

      // validasi kepemilikan
      if (ticket.owner.toLowerCase() !== walletAddress.toLowerCase()) {
        throw new BadRequestException(
          `Validasi gagal: Alamat dompet ini tidak sama dengan pemilik tiket di blockchain`,
        );
      }

      // Cegah transaksi dikirim jika tiket sudah pernah dipakai sebelumnya (pencegahan double spending)
      if (ticket.used === true) {
        throw new BadRequestException(
          `Validasi gagal: Tiket ini sudah pernah digunakan`,
        );
      }

      // MySQL dulu: tandai used=1 secara kondisional (hanya berhasil jika masih 0)
      const updateResult = await this.ticketCacheRepository
        .createQueryBuilder()
        .update()
        .set({ used: 1, syncedAt: new Date() })
        .where('tokenId = :tokenId AND used = 0', { tokenId })
        .execute();
      if (!updateResult.affected) {
        throw new BadRequestException(
          `Tiket #${tokenId} belum tercatat di database atau sedang/sudah digunakan`,
        );
      }

      // Baru eksekusi markUsed di smart contract; kembalikan used=0 jika gagal
      let hash: `0x${string}`;
      let receipt: { blockNumber: bigint };
      try {
        hash = await this.walletClient.writeContract({
          address: this.contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'markUsed',
          args: [BigInt(tokenId)],
        });
        console.log(
          `Transaksi redeem dikirim ke Sepolia dengan txHash: ${hash}. Menunggu konfirmasi blok ...`,
        );
        receipt = await this.waitForSuccess(hash);
      } catch (txError) {
        await this.ticketCacheRepository.update(
          { tokenId },
          { used: 0, syncedAt: new Date() },
        );
        throw txError;
      }

      this.notifyTicketOwner(tokenId, this.ticketUsedNotification(tokenId));

      return {
        success: true,
        message: 'Tiket berhasil digunakan (Redeemed)!',
        txHash: hash,
        blockNumber: Number(receipt.blockNumber),
      };
    } catch (error: any) {
      console.error('Error redeem ticket:', error);
      // NestJS Exception Filter: melempar error HTTP 400 ke frontend
      throw new BadRequestException(
        error?.shortMessage || error?.message || 'Gagal menukar tiket',
      );
    }
  }

  private getNfcSecret(): string {
    const secret =
      this.configService.get<string>('NFC_HMAC_SECRET')?.trim() ||
      this.configService.get<string>('NIK_HASH_PEPPER')?.trim() ||
      this.configService.get<string>('ADMIN_PRIVATE_KEY')?.trim();
    if (!secret) {
      throw new InternalServerErrorException(
        'Konfigurasi rahasia NFC belum diatur',
      );
    }
    return secret;
  }

  async getNfcStatus() {
    await this.nfcService?.ensureReaders?.();
    return (
      this.nfcService?.getStatus() ?? {
        available: false,
        readers: [],
        activeCardUid: null,
      }
    );
  }

  private async assertCanWriteTicketNfc(
    tokenId: number,
    actor: { walletAddress?: string; organizerUserId?: number },
  ) {
    const ticket = await this.getTicket(tokenId);

    const cachedTicket = await this.ticketCacheRepository.findOne({
      where: { tokenId },
    });

    const actorWallet = actor.walletAddress?.trim();
    const isOwner =
      Boolean(actorWallet) &&
      ticket.owner.toLowerCase() === actorWallet!.toLowerCase();

    let isOrganizerOwner = false;
    if (
      !isOwner &&
      actor.organizerUserId !== undefined &&
      actor.organizerUserId !== null
    ) {
      const organizerRows = await this.orderRepository.manager.query(
        'SELECT id FROM organizers WHERE users_id = ? LIMIT 1',
        [actor.organizerUserId],
      );
      const eventRows = cachedTicket?.eventsId
        ? await this.orderRepository.manager.query(
            'SELECT id, organizers_id FROM events WHERE id = ? LIMIT 1',
            [cachedTicket.eventsId],
          )
        : await this.orderRepository.manager.query(
            'SELECT id, organizers_id FROM events WHERE on_chain_event_id = ? LIMIT 1',
            [String(ticket.eventId)],
          );

      isOrganizerOwner =
        Boolean(organizerRows && organizerRows.length > 0) &&
        Boolean(eventRows && eventRows.length > 0) &&
        Number(eventRows[0].organizers_id) === Number(organizerRows[0].id);
    }

    if (!isOwner && !isOrganizerOwner) {
      throw new ForbiddenException(
        'Anda tidak berhak menulis tiket ini ke tag NFC.',
      );
    }

    if (!cachedTicket) {
      throw new BadRequestException('Data cache tiket belum ditemukan.');
    }

    // Pembeli biasa tidak boleh menulis ulang tiket yang sudah terpakai;
    // Organizer pemilik event tetap boleh menulis gelang NFC setelah check-in QR + NIK.
    if (!isOrganizerOwner && (ticket.used || Boolean(cachedTicket.used))) {
      throw new BadRequestException(
        'Tiket sudah dipakai, tidak dapat ditulis ke tag NFC.',
      );
    }

    return { ticket, cachedTicket };
  }

  private async verifyParsedNfcTicket(parsed: NfcTicketPayload) {
    const cachedTicket = await this.ticketCacheRepository.findOne({
      where: { tokenId: parsed.tokenId },
      relations: { event: { ticketCategories: true }, order: true },
    });

    if (!cachedTicket) {
      throw new BadRequestException(
        'Tiket pada tag NFC tidak ditemukan di database.',
      );
    }

    if (
      !cachedTicket.nfcTagUid ||
      normalizeTagUid(cachedTicket.nfcTagUid) !== parsed.tagUid
    ) {
      throw new BadRequestException(
        'Tag NFC ini sudah tidak aktif (tiket telah dipindahkan atau ditulis ulang ke tag lain).',
      );
    }

    const onChainTicket = await this.getTicket(parsed.tokenId);
    if (onChainTicket.used && !Boolean(cachedTicket.used)) {
      await this.ticketCacheRepository.update(
        { tokenId: parsed.tokenId },
        { used: 1, syncedAt: new Date() },
      );
    }

    if (
      onChainTicket.owner.toLowerCase() !== parsed.ownerWallet.toLowerCase()
    ) {
      throw new BadRequestException(
        'Kepemilikan tiket di tag NFC sudah berubah (kemungkinan sudah di-resale).',
      );
    }

    const categoryName =
      onChainTicket.categoryName ||
      cachedTicket.order?.ticketCategory?.name ||
      null;
    const humanDetails = await this.resolveTicketHumanDetails(
      parsed.tokenId,
      onChainTicket.owner,
      cachedTicket,
    );

    return {
      tokenId: parsed.tokenId,
      walletAddress: onChainTicket.owner,
      tagUid: parsed.tagUid,
      nfcProof: parsed.proof,
      eventName:
        onChainTicket.eventName || cachedTicket.event?.eventName || null,
      categoryName,
      ownerName: humanDetails.ownerName,
      venueLocation: humanDetails.venueLocation,
      startDate: humanDetails.startDate,
      used: Boolean(onChainTicket.used || cachedTicket.used),
    };
  }

  private async resolveTicketHumanDetails(
    tokenId: number,
    ownerWallet?: string | null,
    existingCache?: TicketCache | null,
  ): Promise<{
    ownerName: string | null;
    venueLocation: string | null;
    startDate: string | null;
  }> {
    let cache = existingCache ?? null;
    if (!cache && typeof this.ticketCacheRepository?.findOne === 'function') {
      try {
        cache = await this.ticketCacheRepository.findOne({
          where: { tokenId },
          relations: { event: true },
        });
      } catch {
        cache = null;
      }
    }

    let ownerName: string | null = null;
    const normalizedWallet = ownerWallet?.trim();
    if (
      normalizedWallet &&
      typeof this.customerRepository?.createQueryBuilder === 'function'
    ) {
      try {
        const customer = await this.customerRepository
          .createQueryBuilder('c')
          .leftJoinAndSelect('c.user', 'u')
          .where('LOWER(c.walletAddress) = LOWER(:wallet)', {
            wallet: normalizedWallet,
          })
          .getOne();
        ownerName = customer?.user?.name ?? null;
      } catch {
        ownerName = null;
      }
    }

    const startDate = cache?.event?.startDate
      ? new Date(cache.event.startDate).toISOString()
      : null;

    return {
      ownerName,
      venueLocation: cache?.event?.venueLocation ?? null,
      startDate,
    };
  }

  async getAdminPurchaseHistory(adminUserId: number, eventId?: number) {
    const adminRows = await this.orderRepository.manager.query(
      'SELECT id FROM admins WHERE users_id = ? AND is_active = 1 LIMIT 1',
      [adminUserId],
    );
    if (!adminRows || adminRows.length === 0) {
      throw new ForbiddenException(
        'Hanya admin aktif yang boleh melihat riwayat pembelian.',
      );
    }

    const eventsRows = (await this.orderRepository.manager.query(
      'SELECT id, on_chain_event_id AS onChainEventId, event_name AS eventName FROM events ORDER BY id DESC',
    )) as Array<{
      id: number;
      onChainEventId: string | null;
      eventName: string;
    }>;

    const cachedTickets = await this.ticketCacheRepository.find({
      where: eventId ? { eventsId: eventId } : undefined,
      relations: { event: true, order: { ticketCategory: true } },
      order: { syncedAt: 'DESC' },
    });

    const customers = await this.customerRepository
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.user', 'u')
      .where('c.walletAddress IS NOT NULL')
      .getMany();
    const ownerByWallet = new Map<
      string,
      { name: string; email: string | null }
    >();
    for (const c of customers) {
      if (c.walletAddress) {
        ownerByWallet.set(c.walletAddress.toLowerCase(), {
          name: c.user?.name || 'Customer',
          email: c.user?.email || null,
        });
      }
    }

    const onChainResults = await Promise.allSettled(
      cachedTickets.map((t) =>
        this.publicClient.readContract({
          address: this.contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'getTicket',
          args: [BigInt(t.tokenId)],
        }),
      ),
    );

    const items = cachedTickets.map((t, index) => {
      const chainRes = onChainResults[index];
      const chainTicket =
        chainRes?.status === 'fulfilled' ? chainRes.value : null;

      const chainPurchasedSec = chainTicket
        ? Number(chainTicket.purchasedAt ?? 0)
        : 0;
      const fallbackDate = t.order?.createdAt || t.syncedAt;
      const purchasedAt =
        chainPurchasedSec > 0
          ? new Date(chainPurchasedSec * 1000).toISOString()
          : fallbackDate
            ? new Date(fallbackDate).toISOString()
            : null;

      const ownerWallet = String(
        chainTicket?.owner || t.ownerWallet || '',
      ).trim();
      const ownerProfile = ownerWallet
        ? ownerByWallet.get(ownerWallet.toLowerCase())
        : undefined;

      return {
        tokenId: t.tokenId,
        eventsId: t.eventsId,
        eventName:
          chainTicket?.eventName || t.event?.eventName || `Event #${t.eventsId}`,
        categoryName:
          chainTicket?.categoryName ||
          t.order?.ticketCategory?.name ||
          'Tiket',
        originalPrice: Number(
          chainTicket?.originalPrice ?? t.originalPrice ?? 0,
        ),
        ownerWallet,
        ownerName: ownerProfile?.name || 'Customer',
        ownerEmail: ownerProfile?.email || null,
        purchasedAt,
        purchasedAtSource:
          chainPurchasedSec > 0 ? ('blockchain' as const) : ('cache' as const),
        txHash: t.order?.txHash || null,
        used: Boolean(chainTicket?.used ?? t.used),
      };
    });

    items.sort((a, b) => {
      const ta = a.purchasedAt ? Date.parse(a.purchasedAt) : 0;
      const tb = b.purchasedAt ? Date.parse(b.purchasedAt) : 0;
      return tb - ta;
    });

    return {
      events: eventsRows.map((e) => ({
        id: Number(e.id),
        onChainEventId: e.onChainEventId,
        eventName: e.eventName,
      })),
      items,
    };
  }

  async writeTicketToNfc(
    tokenId: number,
    actor: { walletAddress?: string; organizerUserId?: number },
  ) {
    if (!this.nfcService) {
      throw new BadRequestException('Layanan NFC tidak tersedia.');
    }

    const { ticket } = await this.assertCanWriteTicketNfc(tokenId, actor);

    const secret = this.getNfcSecret();
    const result = await this.nfcService.writeTicketTag((tagUid) =>
      buildNfcTagText({
        tokenId,
        ownerWallet: ticket.owner,
        tagUid,
        secret,
      }),
    );

    await this.ticketCacheRepository.update(
      { tokenId },
      { nfcTagUid: result.tagUid, syncedAt: new Date() },
    );
    this.removePendingNfcWrite(tokenId, actor.organizerUserId);

    return {
      success: true,
      tokenId,
      tagUid: result.tagUid,
      ownerWallet: ticket.owner,
      readerName: result.readerName,
    };
  }

  async prepareNfcWrite(
    tokenId: number,
    actor: { tagUid: string; walletAddress?: string; organizerUserId?: number },
  ) {
    const normalizedUid = normalizeTagUid(actor.tagUid || '');
    if (!normalizedUid) {
      throw new BadRequestException('UID kartu NFC tidak valid.');
    }

    const { ticket } = await this.assertCanWriteTicketNfc(tokenId, actor);
    const secret = this.getNfcSecret();
    const rawText = buildNfcTagText({
      tokenId,
      ownerWallet: ticket.owner,
      tagUid: normalizedUid,
      secret,
    });

    return {
      rawText,
      tagUid: normalizedUid,
      ownerWallet: ticket.owner,
    };
  }

  async confirmNfcWrite(
    tokenId: number,
    actor: { tagUid: string; walletAddress?: string; organizerUserId?: number },
  ) {
    const normalizedUid = normalizeTagUid(actor.tagUid || '');
    if (!normalizedUid) {
      throw new BadRequestException('UID kartu NFC tidak valid.');
    }

    const { ticket } = await this.assertCanWriteTicketNfc(tokenId, actor);

    await this.ticketCacheRepository.update(
      { tokenId },
      { nfcTagUid: normalizedUid, syncedAt: new Date() },
    );
    this.removePendingNfcWrite(tokenId, actor.organizerUserId);

    return {
      success: true,
      tokenId,
      tagUid: normalizedUid,
      ownerWallet: ticket.owner,
    };
  }

  async provisionNfcHce(
    tokenId: number,
    actor: { walletAddress?: string },
  ) {
    // Owner-only: do not pass organizerUserId so organizers cannot bypass the used-ticket guard.
    const { ticket } = await this.assertCanWriteTicketNfc(tokenId, {
      walletAddress: actor.walletAddress,
    });
    const activeListing = await this.resaleListingRepository.findOne({
      where: [
        { ticketCacheTokenId: tokenId, status: ResaleStatus.PENDING },
        { ticketCacheTokenId: tokenId, status: ResaleStatus.ACTIVE },
        { ticketCacheTokenId: tokenId, status: ResaleStatus.LOCKED },
        { ticketCacheTokenId: tokenId, status: ResaleStatus.CANCELLING },
        { ticketCacheTokenId: tokenId, status: ResaleStatus.TRANSFERRING },
      ],
    });
    if (activeListing) {
      throw new BadRequestException(
        'Tiket sedang dijual di marketplace, tidak dapat disimpan ke NFC HP.',
      );
    }

    const hceTagId = generateHceTagId();
    const rawText = buildNfcHceText({
      tokenId,
      ownerWallet: ticket.owner,
      hceTagId,
      secret: this.getNfcSecret(),
    });

    await this.ticketCacheRepository.update(
      { tokenId },
      { nfcTagUid: hceTagId, syncedAt: new Date() },
    );

    return {
      tokenId,
      hceTagId,
      rawText,
      deepLinkUrl: `nftix://nfc/import?payload=${encodeURIComponent(rawText)}`,
    };
  }

  async readTicketFromNfc() {
    if (!this.nfcService) {
      throw new BadRequestException('Layanan NFC tidak tersedia.');
    }

    const secret = this.getNfcSecret();
    const { tagUid, rawText, readerName } =
      await this.nfcService.readTicketTag();

    const parsed = parseAndVerifyNfcTicketText({
      rawText,
      tagUid,
      secret,
    });
    if (!parsed) {
      throw new BadRequestException(
        'Tag NFC bukan tiket NFTix yang valid atau tanda tangan tidak cocok.',
      );
    }

    const verified = await this.verifyParsedNfcTicket(parsed);
    return {
      ...verified,
      readerName,
    };
  }

  async verifyNfcTagPayload(dto: { tagUid: string; rawText: string }) {
    const normalizedUid = normalizeTagUid(dto?.tagUid || '');
    const rawText = dto?.rawText?.trim() || '';
    if (!normalizedUid || !rawText) {
      throw new BadRequestException(
        'UID kartu dan payload tag NFC wajib disertakan.',
      );
    }

    const secret = this.getNfcSecret();
    const parsed = parseAndVerifyNfcTicketText({
      rawText,
      tagUid: normalizedUid,
      secret,
    });
    if (!parsed) {
      throw new BadRequestException(
        'Tag NFC bukan tiket NFTix yang valid atau tanda tangan tidak cocok.',
      );
    }

    return this.verifyParsedNfcTicket(parsed);
  }

  // Verifikasi Dual-Scan Gerbang Masuk (Venue Gate Access Control):
  // 1. Validasi Dynamic QR Code WebAuthn (anti-screenshot, expiry 60 detik)
  // 2. Validasi KTP Fisik via HMAC hash NIK on-chain (UU PDP Compliance)
  // 3. Eksekusi markUsed(tokenId) di smart contract
  // Pakai lock yang sama dengan listing/beli resale: tiket tidak bisa dijual dan dipakai bersamaan
  async verifyDualScanGate(dto: DualScanVerifyDto) {
    return this.withTicketLock(dto.tokenId, () => this.checkInTicket(dto));
  }

  // Tiket yang masih dijual tidak boleh dipakai masuk, supaya pembeli resale tidak membayar tiket hangus
  private async assertNotOnResale(tokenId: number) {
    const listing = await this.resaleListingRepository.findOne({
      where: {
        ticketCacheTokenId: tokenId,
        status: In([
          ResaleStatus.ACTIVE,
          ResaleStatus.LOCKED,
          ResaleStatus.TRANSFERRING,
        ]),
      },
    });
    if (listing) {
      throw new BadRequestException(
        `Tiket #${tokenId} sedang dijual di pasar resale. Pemilik harus membatalkan listing dulu.`,
      );
    }
  }

  private async checkInTicket(dto: DualScanVerifyDto) {
    try {
      const walletTrimmed = dto.walletAddress?.trim() || '';
      const isManualMode = dto.signature === '0xmanual' && !walletTrimmed;
      const isNfcMode = dto.signature === '0xnfc';

      // 1. Validasi masa berlaku Dynamic QR Code (Maksimal 60 detik) & kelengkapan WebAuthn jika bukan mode manual/NFC
      if (isManualMode) {
        if (!dto.nik || dto.nik.trim().length !== 16) {
          throw new BadRequestException(
            'Verifikasi KTP Wajib: Masukkan 16 digit NIK fisik pengunjung.',
          );
        }
      } else if (isNfcMode) {
        if (!walletTrimmed) {
          throw new BadRequestException(
            'Data tag NFC tidak valid: alamat dompet tidak ditemukan.',
          );
        }
        const nfcTagUid = dto.nfcTagUid?.trim();
        const nfcProof = dto.nfcProof?.trim();
        if (!nfcTagUid || !nfcProof) {
          throw new BadRequestException(
            'Data tag NFC tidak lengkap: UID dan bukti kriptografis wajib disertakan.',
          );
        }
        if (!dto.nik || dto.nik.trim().length !== 16) {
          throw new BadRequestException(
            'Verifikasi KTP Wajib: Masukkan 16 digit NIK fisik pengunjung.',
          );
        }
        const expectedProof = /^HCE[0-9A-F]{16}$/i.test(nfcTagUid)
          ? computeNfcHceProof({
              tokenId: dto.tokenId,
              ownerWallet: walletTrimmed,
              hceTagId: nfcTagUid,
              secret: this.getNfcSecret(),
            })
          : computeNfcProof({
              tokenId: dto.tokenId,
              ownerWallet: walletTrimmed,
              tagUid: nfcTagUid,
              secret: this.getNfcSecret(),
            });
        const actualBuf = Buffer.from(nfcProof.toLowerCase(), 'utf8');
        const expectedBuf = Buffer.from(expectedProof.toLowerCase(), 'utf8');
        if (
          actualBuf.length !== expectedBuf.length ||
          !crypto.timingSafeEqual(actualBuf, expectedBuf)
        ) {
          throw new BadRequestException(
            'Bukti kriptografis tag NFC tidak valid.',
          );
        }
      } else {
        if (!walletTrimmed) {
          throw new BadRequestException(
            'Dynamic QR code tidak valid: alamat dompet tidak ditemukan.',
          );
        }
        if (!dto.signedAt) {
          throw new BadRequestException(
            'Dynamic QR code tidak valid: timestamp penandatanganan tidak ditemukan.',
          );
        }
        const signedTime = new Date(dto.signedAt).getTime();
        const currentTime = Date.now();
        const timeDiffSeconds = Math.floor((currentTime - signedTime) / 1000);

        if (isNaN(signedTime) || timeDiffSeconds > 60 || timeDiffSeconds < -5) {
          throw new BadRequestException(
            'QR Code tiket sudah kedaluwarsa (masa aktif 60 detik). Minta pengunjung merefresh QR Code di HP-nya.',
          );
        }
        if (
          !dto.signature?.trim() ||
          !dto.authenticatorData?.trim() ||
          !dto.clientDataJSON?.trim()
        ) {
          throw new BadRequestException(
            'Dynamic QR code tidak valid: bukti tanda tangan WebAuthn tidak lengkap.',
          );
        }
        if (
          dto.nonce === undefined ||
          dto.nonce === null ||
          typeof dto.nonce !== 'number' ||
          !Number.isFinite(dto.nonce)
        ) {
          throw new BadRequestException(
            'Dynamic QR code tidak valid: nonce WebAuthn tidak ditemukan.',
          );
        }
      }

      // 2. Ambil data tiket dan kunci baris MySQL dengan status used cek idempotensi
      const cachedTicket = await this.ticketCacheRepository.findOne({
        where: { tokenId: dto.tokenId },
        relations: { order: true },
      });

      if (cachedTicket && Boolean(cachedTicket.used)) {
        throw new BadRequestException(
          `Tiket #${dto.tokenId} sudah pernah digunakan (ALREADY USED). Akses masuk ditolak!`,
        );
      }

      await this.assertNotOnResale(dto.tokenId);

      // Ambil data tiket on-chain untuk cek status pemakaian & kepemilikan dompet
      const ticket = await this.getTicket(dto.tokenId);

      // Isolasi akses organizer: pastikan tiket milik event dari organizer yang sedang login

      const organizerRows = await this.orderRepository.manager.query(
        'SELECT id FROM organizers WHERE users_id = ? LIMIT 1',
        [dto.organizerUserId],
      );
      const eventRows = cachedTicket?.eventsId
        ? await this.orderRepository.manager.query(
            'SELECT id, organizers_id FROM events WHERE id = ? LIMIT 1',
            [cachedTicket.eventsId],
          )
        : await this.orderRepository.manager.query(
            'SELECT id, organizers_id FROM events WHERE on_chain_event_id = ? LIMIT 1',
            [String(ticket.eventId)],
          );

      if (
        !organizerRows ||
        organizerRows.length === 0 ||
        !eventRows ||
        eventRows.length === 0 ||
        Number(eventRows[0].organizers_id) !== Number(organizerRows[0].id)
      ) {
        throw new ForbiddenException(
          'Akses ditolak: Tiket ini bukan milik event organizer Anda.',
        );
      }

      if (ticket.used) {
        // Jika di on-chain sudah used tapi di DB belum, sinkronkan langsung
        await this.ticketCacheRepository.update(
          { tokenId: dto.tokenId },
          { used: 1, syncedAt: new Date() },
        );
        throw new BadRequestException(
          `Tiket #${dto.tokenId} sudah pernah digunakan (ALREADY USED). Akses masuk ditolak!`,
        );
      }

      const targetWallet = (walletTrimmed || ticket.owner).toLowerCase();

      if (
        !isManualMode &&
        ticket.owner.toLowerCase() !== walletTrimmed.toLowerCase()
      ) {
        throw new BadRequestException(
          'Alamat dompet di QR Code tidak cocok dengan pemilik sah tiket di blockchain!',
        );
      }

      if (isNfcMode) {
        if (
          !cachedTicket?.nfcTagUid ||
          normalizeTagUid(cachedTicket.nfcTagUid) !==
            normalizeTagUid(dto.nfcTagUid!)
        ) {
          throw new BadRequestException(
            'Tag NFC tidak cocok dengan tag aktif tiket ini.',
          );
        }
      }

      // 3. Validasi KTP Fisik: Hitung HMAC hash NIK (Wajib untuk Dual-Scan Gate Admission)
      if (!dto.nik || dto.nik.trim().length !== 16) {
        throw new BadRequestException(
          'Verifikasi KTP Wajib: Masukkan 16 digit NIK fisik pengunjung untuk mencocokkan identitas pemilik tiket!',
        );
      }

      const cleanNik = dto.nik.trim();
      const computedNikHash = hashNik(
        cleanNik,
        this.configService.get<string>('NIK_HASH_PEPPER'),
      );

      // Cek dulu kecocokan NIK di tabel customer MySQL (sangat cepat <5ms)
      let customer = await this.customerRepository.findOne({
        where: { walletAddress: targetWallet },
        relations: { user: true, kycRecord: true },
      });
      if (!customer && (walletTrimmed || ticket.owner) !== targetWallet) {
        customer = await this.customerRepository.findOne({
          where: { walletAddress: walletTrimmed || ticket.owner },
          relations: { user: true, kycRecord: true },
        });
      }

      // Sumber kebenaran identitas: userIdentities[ownerOf(tokenId)] on-chain (bukan MySQL)
      const registeredNikHash = await this.publicClient.readContract({
        address: this.contractAddress,
        abi: TICKET_CONTRACT_ABI,
        functionName: 'getUserIdentity',
        args: [ticket.owner as `0x${string}`],
      });

      if (
        !registeredNikHash ||
        registeredNikHash ===
          '0x0000000000000000000000000000000000000000000000000000000000000000' ||
        registeredNikHash.toLowerCase() !== computedNikHash.toLowerCase()
      ) {
        throw new BadRequestException(
          'Verifikasi KTP Gagal: NIK KTP fisik tidak cocok dengan pemilik sah tiket ini di blockchain!',
        );
      }

      // 3b. Verifikasi Kriptografis WebAuthn P-256 ECDSA (dilakukan SEBELUM update used = 1)
      if (!isManualMode && !isNfcMode) {
        if (!customer) {
          throw new BadRequestException(
            'Data pemilik passkey WebAuthn tidak ditemukan untuk dompet ini.',
          );
        }

        const credentialIdFilter = dto.credentialId?.trim();
        const credentials = await this.passkeyCredentialRepository.find({
          where: credentialIdFilter
            ? { customersId: customer.id, credentialId: credentialIdFilter }
            : { customersId: customer.id },
        });

        if (!credentials || credentials.length === 0) {
          throw new BadRequestException(
            'Kredensial passkey WebAuthn tidak ditemukan untuk pemilik tiket ini.',
          );
        }

        const clientDataBuf = Buffer.from(
          dto.clientDataJSON!.trim(),
          'base64url',
        );
        let parsedClientData: { type?: unknown; challenge?: unknown } | null =
          null;
        try {
          const decoded: unknown = JSON.parse(clientDataBuf.toString('utf8'));
          if (decoded && typeof decoded === 'object') {
            parsedClientData = decoded as {
              type?: unknown;
              challenge?: unknown;
            };
          }
        } catch {
          parsedClientData = null;
        }

        if (
          !parsedClientData ||
          parsedClientData.type !== 'webauthn.get' ||
          typeof parsedClientData.challenge !== 'string' ||
          parsedClientData.challenge.length === 0
        ) {
          throw new BadRequestException(
            'Payload clientDataJSON WebAuthn tidak valid.',
          );
        }

        const expectedChallengeStr = `NFTIX-AUTH:Token#${dto.tokenId}:Owner#${walletTrimmed}:Nonce#${dto.nonce}:Time#${dto.signedAt}`;
        const expectedChallenge = Buffer.from(
          expectedChallengeStr,
          'utf8',
        ).toString('base64url');
        if (parsedClientData.challenge !== expectedChallenge) {
          throw new BadRequestException(
            'Challenge WebAuthn QR Code tidak cocok dengan tiket dan waktu penandatanganan.',
          );
        }

        const authDataBuf = Buffer.from(
          dto.authenticatorData!.trim(),
          'base64url',
        );
        if (authDataBuf.length < 37 || (authDataBuf[32] & 0x01) === 0) {
          throw new BadRequestException(
            'Data autentikator WebAuthn tidak valid atau kehadiran pengguna tidak terverifikasi.',
          );
        }

        const sigRaw = dto.signature!.trim();
        let signatureBuf: Buffer;
        if (/^0x/i.test(sigRaw)) {
          const hex = sigRaw.slice(2);
          if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
            throw new BadRequestException(
              'Format hex tanda tangan WebAuthn tidak valid.',
            );
          }
          signatureBuf = Buffer.from(hex, 'hex');
        } else if (/^[0-9a-fA-F]+$/.test(sigRaw) && sigRaw.length % 2 === 0) {
          signatureBuf = Buffer.from(sigRaw, 'hex');
        } else {
          signatureBuf = Buffer.from(sigRaw, 'base64url');
        }

        if (signatureBuf.length === 0) {
          throw new BadRequestException(
            'Tanda tangan WebAuthn kosong atau tidak valid.',
          );
        }

        const clientDataHash = crypto
          .createHash('sha256')
          .update(clientDataBuf)
          .digest();
        const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);

        const isSignatureValid = credentials.some((cred) => {
          try {
            const xBig = BigInt(cred.publicKeyX);
            const yBig = BigInt(cred.publicKeyY);
            if (xBig < 0n || yBig < 0n) {
              return false;
            }
            const xHex = xBig.toString(16);
            const yHex = yBig.toString(16);
            if (xHex.length > 64 || yHex.length > 64) {
              return false;
            }
            const xB64 = Buffer.from(xHex.padStart(64, '0'), 'hex').toString(
              'base64url',
            );
            const yB64 = Buffer.from(yHex.padStart(64, '0'), 'hex').toString(
              'base64url',
            );
            const publicKey = crypto.createPublicKey({
              key: {
                kty: 'EC',
                crv: 'P-256',
                x: xB64,
                y: yB64,
              },
              format: 'jwk',
            });
            return crypto.verify(
              'sha256',
              signedPayload,
              publicKey,
              signatureBuf,
            );
          } catch {
            return false;
          }
        });

        if (!isSignatureValid) {
          throw new BadRequestException(
            'Tanda tangan passkey WebAuthn tidak valid atau QR Code dipalsukan!',
          );
        }
      }

      // 4. Atomic Pessimistic State Update:
      // Cegah Race Condition (Double-scan serentak dalam milidetik di pintu gerbang yang berbeda)
      // Jalankan update kondisional: Hanya berhasil jika used masih 0
      const updateResult = await this.ticketCacheRepository
        .createQueryBuilder()
        .update()
        .set({ used: 1, syncedAt: new Date() })
        .where('tokenId = :tokenId AND used = 0', { tokenId: dto.tokenId })
        .execute();

      if (updateResult.affected === 0) {
        throw new BadRequestException(
          `Tiket #${dto.tokenId} sedang atau sudah diproses masuk di gerbang lain!`,
        );
      }

      // 5. Eksekusi markUsed(tokenId) on-chain
      let hash: `0x${string}`;
      try {
        hash = await this.walletClient.writeContract({
          address: this.contractAddress,
          abi: TICKET_CONTRACT_ABI,
          functionName: 'markUsed',
          args: [BigInt(dto.tokenId)],
        });

        const receipt = await this.waitForSuccess(hash);

        this.notifyTicketOwner(
          dto.tokenId,
          this.ticketUsedNotification(dto.tokenId),
        );

        const ownerName =
          customer?.kycRecord?.fullName?.trim() ||
          customer?.user?.name?.trim() ||
          'Pemegang Tiket Terverifikasi';
        const fallbackPurchaseDate =
          cachedTicket?.order?.createdAt ?? cachedTicket?.syncedAt;
        const purchasedAt =
          ticket.purchasedAt && ticket.purchasedAt > 0
            ? new Date(ticket.purchasedAt * 1000).toISOString()
            : fallbackPurchaseDate
              ? new Date(fallbackPurchaseDate).toISOString()
              : null;
        const kycVerifiedAt = customer?.kycRecord?.verifiedAt
          ? new Date(customer.kycRecord.verifiedAt).toISOString()
          : null;
        const verificationMethod = isManualMode
          ? 'Pengecekan Manual Gerbang'
          : isNfcMode
            ? 'Tag NFC + KTP Fisik'
            : 'Passkey Perangkat (QR Dinamis)';
        const eventName = ticket.eventName || null;
        const categoryName = ticket.categoryName || null;

        if (!isNfcMode && dto.organizerUserId) {
          this.enqueuePendingNfcWrite(Number(dto.organizerUserId), {
            tokenId: dto.tokenId,
            eventName,
            categoryName,
            ownerName,
            queuedAt: new Date().toISOString(),
          });
        }

        return {
          success: true,
          message: 'Verifikasi Berhasil! Pengunjung dipersilakan masuk.',
          tokenId: dto.tokenId,
          walletAddress: dto.walletAddress,
          txHash: hash,
          blockNumber: Number(receipt.blockNumber),
          ownerName,
          purchasedAt,
          kycVerifiedAt,
          verificationMethod,
          eventName,
          categoryName,
        };
      } catch (txError: any) {
        // Rollback state DB lokal jika transaksi smart contract gagal
        await this.ticketCacheRepository.update(
          { tokenId: dto.tokenId },
          { used: 0, syncedAt: new Date() },
        );
        throw txError;
      }
    } catch (error: any) {
      console.error('[Dual-Scan] Verifikasi gagal:', error);
      if (
        error instanceof ForbiddenException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new BadRequestException(
        error?.shortMessage ||
          error?.message ||
          'Verifikasi tiket di gerbang gagal',
      );
    }
  }
  getPendingNfcWrites(organizerUserId: number) {
    return this.pendingNfcWriteQueue.get(Number(organizerUserId)) ?? [];
  }

  dismissPendingNfcWrite(organizerUserId: number, tokenId: number) {
    this.removePendingNfcWrite(tokenId, organizerUserId);
    return { success: true };
  }

  private enqueuePendingNfcWrite(
    organizerUserId: number,
    item: {
      tokenId: number;
      eventName: string | null;
      categoryName: string | null;
      ownerName: string | null;
      queuedAt: string;
    },
  ) {
    const existing = this.pendingNfcWriteQueue.get(organizerUserId) ?? [];
    const filtered = existing.filter((x) => x.tokenId !== item.tokenId);
    filtered.push(item);
    this.pendingNfcWriteQueue.set(organizerUserId, filtered);
  }

  private removePendingNfcWrite(tokenId: number, organizerUserId?: number) {
    if (organizerUserId !== undefined && organizerUserId !== null) {
      const list = this.pendingNfcWriteQueue.get(Number(organizerUserId));
      if (!list) return;
      const next = list.filter((x) => x.tokenId !== tokenId);
      if (next.length === 0) {
        this.pendingNfcWriteQueue.delete(Number(organizerUserId));
      } else {
        this.pendingNfcWriteQueue.set(Number(organizerUserId), next);
      }
      return;
    }
    for (const [orgId, list] of this.pendingNfcWriteQueue.entries()) {
      const next = list.filter((x) => x.tokenId !== tokenId);
      if (next.length === 0) {
        this.pendingNfcWriteQueue.delete(orgId);
      } else {
        this.pendingNfcWriteQueue.set(orgId, next);
      }
    }
  }

  // Endpoint untuk mengecek status dan kepemilikan tiket on-chain (Gratis Gas)
  async getTicket(tokenId: number): Promise<{
    tokenId: number;
    eventId: number;
    categoryId: number;
    originalPrice: number;
    used: boolean;
    owner: `0x${string}` | string;
    eventName?: string;
    categoryName?: string;
    organizerName?: string;
    eventURI?: string;
    ownerIdentityHash?: `0x${string}` | string;
    purchasedAt?: number;
    ownerName?: string | null;
    venueLocation?: string | null;
    startDate?: string | null;
  }> {
    try {
      // ambil struct TicketInfo langsung dari Sepolia
      const ticket = await this.publicClient.readContract({
        address: this.contractAddress,
        abi: TICKET_CONTRACT_ABI,
        functionName: 'getTicket',
        args: [BigInt(tokenId)],
      });

      const humanDetails = await this.resolveTicketHumanDetails(
        Number(ticket.tokenId ?? tokenId),
        ticket.owner,
      );

      return {
        tokenId: Number(ticket.tokenId ?? tokenId),
        eventId: Number(ticket.eventId),
        categoryId: Number(ticket.categoryId),
        eventName: ticket.eventName,
        categoryName: ticket.categoryName,
        organizerName: ticket.organizerName,
        eventURI: ticket.eventURI,
        owner: ticket.owner,
        ownerIdentityHash: ticket.ownerIdentityHash,
        originalPrice: Number(ticket.originalPrice),
        used: ticket.used,
        purchasedAt: Number(ticket.purchasedAt ?? 0),
        ownerName: humanDetails.ownerName,
        venueLocation: humanDetails.venueLocation,
        startDate: humanDetails.startDate,
      };
    } catch (error: any) {
      throw new BadRequestException('Tiket tidak ditemukan di blockchain');
    }
  }

  // Mengambil status spesifik 1 tiket untuk auto-polling real-time
  async getTicketStatus(tokenId: number) {
    const cached = await this.ticketCacheRepository.findOne({
      where: { tokenId },
    });
    if (!cached) {
      throw new NotFoundException(`Tiket #${tokenId} tidak ditemukan`);
    }
    return {
      tokenId: cached.tokenId,
      used: Boolean(cached.used),
      syncedAt: cached.syncedAt,
    };
  }

  // Mengambil seluruh tiket milik dompet dari database cache lokal (MySQL)
  async getUserTickets(walletAddress: string) {
    // Pulihkan order yang berhenti di MINTING (server mati / receipt gagal dibaca).
    // Hanya order lama, supaya tidak balapan dengan proses mint yang masih berjalan.
    const customer = await this.customerRepository.findOne({
      where: { walletAddress },
    });
    if (customer) {
      const stuckOrders = await this.orderRepository.find({
        where: {
          customersId: customer.id,
          status: OrderStatus.MINTING,
          createdAt: LessThan(new Date(Date.now() - 2 * RESERVATION_TTL_MS)),
        },
        relations: { ticketCategory: true, customer: { user: true } },
      });
      for (const order of stuckOrders) {
        if (order.txHash) {
          await this.settleSentMint(
            order,
            order.txHash as `0x${string}`,
            'Transaksi mint revert di blockchain',
          );
        }
      }
    }

    // Pulihkan resale yang berhenti di TRANSFERRING padahal NFT sudah pindah ke wallet ini
    const stuckTransfers = await this.resaleListingRepository.find({
      where: { buyerWallet: walletAddress, status: ResaleStatus.TRANSFERRING },
    });
    for (const r of stuckTransfers) {
      await this.recoverStuckResale(r.id, r.ticketCacheTokenId);
    }

    // Sinkronkan transaksi resale yang masih berstatus LOCKED milik wallet ini jika sudah settlement di Midtrans
    const pendingResales = await this.resaleListingRepository.find({
      where: {
        buyerWallet: walletAddress,
        status: ResaleStatus.LOCKED,
      },
    });

    for (const r of pendingResales) {
      await this.reconcileMidtransResale(r);
    }

    const cachedTickets = await this.ticketCacheRepository.find({
      where: { ownerWallet: walletAddress.toLowerCase() },
      relations: { event: { ticketCategories: true }, order: true },
      order: { tokenId: 'ASC' },
    });

    // Ambil daftar token yang saat ini sedang aktif di pasar resale
    const activeResales = await this.resaleListingRepository.find({
      where: [
        { status: ResaleStatus.PENDING },
        { status: ResaleStatus.ACTIVE },
        { status: ResaleStatus.LOCKED },
        { status: ResaleStatus.CANCELLING },
        { status: ResaleStatus.TRANSFERRING },
      ],
    });
    const listedTokenIds = new Set(
      activeResales.map((r) => r.ticketCacheTokenId),
    );

    return cachedTickets.map((t) => {
      const rawOrderCatId =
        t.order?.ticketCategoriesId ?? t.order?.ticketCategory?.id;
      const parsedOrderCatId =
        rawOrderCatId !== undefined &&
        rawOrderCatId !== null &&
        String(rawOrderCatId).trim() !== ''
          ? Number(rawOrderCatId)
          : NaN;
      const matchedByPrice = t.event?.ticketCategories?.find(
        (c) => Number(c.price) === Number(t.originalPrice),
      );
      const parsedFallbackCatId = matchedByPrice
        ? Number(matchedByPrice.id)
        : NaN;
      const categoryId =
        Number.isFinite(parsedOrderCatId) && parsedOrderCatId > 0
          ? parsedOrderCatId
          : Number.isFinite(parsedFallbackCatId) && parsedFallbackCatId > 0
            ? parsedFallbackCatId
            : 1;

      return {
        tokenId: t.tokenId,
        eventId: t.eventsId,
        categoryId,
        originalPrice: Number(t.originalPrice),
        used: Boolean(t.used),
        owner: t.ownerWallet,
        seatIndex: t.seatNumber,
        isListed: listedTokenIds.has(t.tokenId),
      };
    });
  }

  async createSnapTransaction(dto: CreateSnapDto) {
    if (dto.quantity !== undefined && Number(dto.quantity) > 1) {
      throw new BadRequestException(
        'Maksimal pembelian adalah 1 tiket per transaksi',
      );
    }
    const qty = 1;

    // Validasi Cloudflare Turnstile sebelum transaksi database
    const turnstileSecret = this.configService.get<string>(
      'TURNSTILE_SECRET_KEY',
    );
    if (turnstileSecret) {
      if (!dto.turnstileToken) {
        throw new BadRequestException(
          'Token verifikasi Cloudflare Turnstile wajib disertakan',
        );
      }

      const verifyRes = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            secret: turnstileSecret,
            response: dto.turnstileToken,
          }),
        },
      );

      const verifyData = await verifyRes.json();
      if (!verifyData.success) {
        console.error(
          '[TURNSTILE] Verifikasi bot gagal:',
          verifyData['error-codes'],
        );
        throw new BadRequestException(
          'Verifikasi bot (Cloudflare Turnstile) gagal atau kedaluwarsa',
        );
      }
      console.log('[TURNSTILE] Lolos verifikasi manusia:', verifyData.hostname);
    }

    // Ambil data event & kategorinya dari database MySQL
    const event = await this.eventsService.findOne(dto.eventId);
    if (event.chainStatus !== EventChainStatus.ACTIVE) {
      throw new BadRequestException(
        'Event belum aktif di blockchain, tiket belum dapat dibeli.',
      );
    }

    // Batas beli = waktu event mulai (saleEndTime hanya akhir sesi flash sale, sisa kuota tetap dijual)
    if (new Date(event.startDate) <= new Date()) {
      throw new BadRequestException(
        'Event sudah dimulai atau selesai, tiket tidak dapat dibeli lagi.',
      );
    }

    // Validasi Flash Sale Time Gate: Cek apakah penjualan sudah dibuka
    if (event.saleStartTime) {
      const now = new Date();
      const saleStart = new Date(event.saleStartTime);
      if (now < saleStart) {
        throw new BadRequestException(
          `Flash sale belum dibuka! Penjualan tiket baru dimulai pada: ${saleStart.toLocaleString('id-ID')}`,
        );
      }
    }

    const category = event.ticketCategories.find(
      (c) => Number(c.id) === Number(dto.categoryId),
    );
    if (!category) {
      throw new BadRequestException('Kategori tiket tidak ditemukan');
    }

    const walletLower = dto.walletAddress.trim().toLowerCase();

    // Hitung biaya tiket + biaya admin untuk transaksi di blockchain
    const totalAdminFee = getAdminFee(Number(category.price) * qty);
    const totalPrice = Number(category.price) * qty + totalAdminFee;

    const { savedOrder, lockedCustomer } =
      await this.orderRepository.manager.transaction(async (manager) => {
        // Kunci baris Customer terlebih dahulu (tanpa join) untuk urutan lock (biar lolos race condition)
        const customer = await manager
          .createQueryBuilder(Customer, 'c')
          .setLock('pessimistic_write')
          .where('LOWER(c.walletAddress) = :walletLower', { walletLower })
          .getOne();

        if (!customer) {
          throw new BadRequestException('Customer tidak ditemukan');
        }

        // Kunci baris TicketCategory kedua untuk mencegah race condition kuota
        const lockedCategory = await manager
          .createQueryBuilder(TicketCategory, 'tc')
          .setLock('pessimistic_write')
          .where('tc.id = :categoryId', { categoryId: String(category.id) })
          .getOne();

        if (!lockedCategory) {
          throw new BadRequestException('Kategori tiket tidak ditemukan');
        }

        // Validasi aturan 1 dompet = maksimal 1 tiket per event across ticket_cache, orders, & resale_listings
        await this.assertWalletEligibleForEvent(
          manager,
          walletLower,
          customer.id,
          lockedCategory.eventsId,
        );

        // Hitung kuota aktif (PAID + PENDING < 10 menit) di dalam transaksi terkunci
        const reservationCutoff = new Date(Date.now() - RESERVATION_TTL_MS);
        const activeOrders = await manager.find(Order, {
          where: [
            {
              ticketCategoriesId: String(lockedCategory.id),
              status: OrderStatus.PAID,
            },
            {
              ticketCategoriesId: String(lockedCategory.id),
              status: OrderStatus.MINTING,
            },
            {
              ticketCategoriesId: String(lockedCategory.id),
              status: OrderStatus.PENDING,
              createdAt: MoreThan(reservationCutoff),
            },
          ],
        });
        const reservedQuota = activeOrders.reduce(
          (sum, order) => sum + (order.amount || 1),
          0,
        );

        if (lockedCategory.quota - reservedQuota < qty) {
          throw new BadRequestException(
            'Semua kuota tiket saat ini sedang dalam proses pembayaran oleh pembeli lain. Silakan coba beberapa saat lagi jika ada pesanan yang batal/kedaluwarsa.',
          );
        }

        // 5. Buat dan simpan order PENDING di dalam transaksi sebelum commit
        const orderId = crypto.randomUUID();
        const newOrder = manager.create(Order, {
          id: orderId,
          amount: qty,
          totalPrice,
          adminFee: totalAdminFee,
          status: OrderStatus.PENDING,
          customersId: customer.id,
          ticketCategoriesId: String(lockedCategory.id),
        });
        const persistedOrder = await manager.save(newOrder);

        return { savedOrder: persistedOrder, lockedCustomer: customer };
      });

    const customerWithUser = lockedCustomer.user
      ? lockedCustomer
      : await this.customerRepository.findOne({
          where: { id: lockedCustomer.id },
          relations: { user: true },
        });

    try {
      const response = await this.midtransRequest(
        'https://app.sandbox.midtrans.com/snap/v1/transactions',
        {
          transaction_details: {
            order_id: savedOrder.id,
            gross_amount: totalPrice,
          },
          // Tutup loket bayar sebelum reservasi kuota di DB dilepas (lihat RESERVATION_TTL_MS)
          expiry: { unit: 'minutes', duration: PAYMENT_EXPIRY_MINUTES },
          // Setelah bayar lewat halaman Midtrans (umumnya di HP), Midtrans mengarahkan pengguna ke sini
          // dan menambahkan ?order_id=...&transaction_status=... di URL
          callbacks: {
            finish: `${(this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/+$/, '')}/dashboard/orders`,
          },
          item_details: [
            {
              id: String(category.id),
              price: Math.round(Number(category.price)),
              quantity: qty,
              name: `${event.eventName} (${category.name})`.slice(0, 50),
            },
            {
              id: 'FEE-ADMIN',
              price: totalAdminFee,
              quantity: 1,
              name: 'Biaya Layanan & Admin',
            },
          ],
          customer_details: {
            first_name: customerWithUser?.user?.name || 'Pelanggan',
            email: customerWithUser?.user?.email || 'customer@example.com',
          },
        },
      );

      const data = await response.json();
      if (!response.ok) {
        console.error('Midtrans Snap Error:', data);
        throw new BadRequestException(
          data.error_message || 'Gagal membuat token Snap Midtrans',
        );
      }

      return {
        token: data.token,
        redirectUrl: data.redirect_url,
        orderId: savedOrder.id,
        grossAmount: totalPrice,
      };
    } catch (snapErr) {
      await this.orderRepository.update(
        { id: savedOrder.id, status: OrderStatus.PENDING },
        { status: OrderStatus.CANCELLED },
      );
      throw snapErr;
    }
  }

  /**
   * Helper rekonsiliasi status pesanan langsung dengan API Midtrans.
   * Digunakan saat polling atau sinkronisasi jika webhook Midtrans belum/tidak menjangkau localhost.
   */
  async reconcileMidtransOrder(order: Order): Promise<void> {
    if (order.status !== OrderStatus.PENDING) {
      return;
    }

    try {
      const response = await this.midtransRequest(
        `https://api.sandbox.midtrans.com/v2/${order.id}/status`,
      );

      if (!response.ok) {
        return;
      }

      const midtransData = await response.json();
      const isPaymentSuccess =
        midtransData.transaction_status === 'settlement' ||
        (midtransData.transaction_status === 'capture' &&
          midtransData.fraud_status === 'accept');

      if (isPaymentSuccess) {
        await this.processPaidOrder(order, midtransData.transaction_id);
      } else if (
        ['cancel', 'expire', 'deny'].includes(
          midtransData.transaction_status,
        ) ||
        // Midtrans belum punya transaksinya = metode bayar tidak pernah dipilih.
        // Setelah loket tutup, order ini tidak mungkin dibayar lagi.
        (midtransData.status_code === '404' &&
          Date.now() - order.createdAt.getTime() > RESERVATION_TTL_MS)
      ) {
        await this.cancelUnpaidOrder(order, midtransData.transaction_id);
      }
    } catch (error) {
      console.error(
        `[Midtrans Reconciliation] Gagal merekonsiliasi order ${order.id}:`,
        error,
      );
    }
  }

  /**
   * Helper rekonsiliasi status resale langsung dengan API Midtrans (saat webhook belum sampai di localhost)
   */
  async reconcileMidtransResale(listing: ResaleListing): Promise<void> {
    if (!listing.buyerMidtransTransactionId) return;

    try {
      const response = await this.midtransRequest(
        `https://api.sandbox.midtrans.com/v2/${listing.buyerMidtransTransactionId}/status`,
      );

      if (!response.ok) return;

      const midtransData = await response.json();
      await this.handleResaleWebhook(
        listing.buyerMidtransTransactionId,
        midtransData.transaction_status,
        midtransData.fraud_status,
        midtransData.transaction_id || null,
        Number(midtransData.gross_amount),
      );

      // Refresh status listing terbaru
      const updated = await this.resaleListingRepository.findOne({
        where: { id: listing.id },
      });
      if (updated) {
        listing.status = updated.status;
      }
    } catch (error) {
      console.error(
        `[Midtrans Resale Reconciliation] Gagal rekonsiliasi resale order ${listing.buyerMidtransTransactionId}:`,
        error,
      );
    }
  }

  // Helper ambil entity order lengkap
  async getOrderEntity(orderId: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: {
        customer: true,
        ticketCategory: true,
      },
    });
    if (!order) {
      throw new BadRequestException(`Order #${orderId} tidak ditemukan`);
    }
    return order;
  }

  // Method pembaca status untuk polling dari frontend dengan rekonsiliasi Midtrans
  async getOrderStatus(orderId: string) {
    // Cabang khusus untuk order pasar sekunder (RESALE-...)
    if (typeof orderId === 'string' && orderId.startsWith('RESALE-')) {
      const listing = await this.resaleListingRepository.findOne({
        where: { buyerMidtransTransactionId: orderId },
        relations: { ticketCache: { event: true } },
      });

      if (listing?.status === ResaleStatus.LOCKED) {
        await this.reconcileMidtransResale(listing);
      }

      // Dicek setelah rekonsiliasi: pembayaran bisa baru ketahuan batal/gagal di langkah itu
      const failedInfo = this.failedResaleOrders.get(orderId);
      if (failedInfo) {
        return {
          orderId,
          status: failedInfo.status,
          refunded: failedInfo.status === 'refunded',
          message: failedInfo.message,
          amount: 1,
          totalPrice: failedInfo.amount,
        };
      }
      if (!listing) {
        throw new BadRequestException(
          `Order resale #${orderId} tidak ditemukan`,
        );
      }

      // Samakan dengan status order reguler supaya halaman pesanan cukup mengenal satu daftar status
      const orderStatusByResale: Partial<Record<ResaleStatus, OrderStatus>> = {
        [ResaleStatus.LOCKED]: OrderStatus.PENDING,
        [ResaleStatus.TRANSFERRING]: OrderStatus.MINTING,
        [ResaleStatus.SOLD]: OrderStatus.PAID,
      };

      return {
        orderId,
        status:
          orderStatusByResale[listing.status] ?? listing.status.toLowerCase(),
        midtransTransactionId: listing.buyerMidtransTransactionId,
        amount: 1,
        totalPrice:
          Number(listing.lockedPrice) + (Number(listing.adminFee) || 0),
        createdAt: listing.listedAt,
      };
    }

    const order = await this.orderRepository.findOne({
      where: { id: orderId },
      relations: {
        customer: true,
        ticketCategory: true,
      },
    });
    if (!order) {
      throw new BadRequestException(`Order #${orderId} tidak ditemukan`);
    }

    if (order.status === OrderStatus.PENDING) {
      await this.reconcileMidtransOrder(order);
      // Reload order dari DB untuk memastikan status terbaru (PAID / CANCELLED / FAILED)
      const updatedOrder = await this.orderRepository.findOne({
        where: { id: orderId },
      });
      if (updatedOrder) {
        order.status = updatedOrder.status;
        order.midtransTransactionId = updatedOrder.midtransTransactionId;
      }
    }

    const failureMessage =
      order.status === OrderStatus.REFUNDED
        ? 'Transaksi Gagal — Dana Anda telah dikembalikan otomatis.'
        : order.status === OrderStatus.FAILED
          ? 'Transaksi Gagal — Pengembalian dana sedang diproses manual.'
          : order.status === OrderStatus.CANCELLED
            ? PAYMENT_CANCELLED_MESSAGE
            : undefined;

    return {
      orderId: order.id,
      status: order.status,
      midtransTransactionId: order.midtransTransactionId,
      txHash: order.txHash,
      amount: order.amount,
      totalPrice: order.totalPrice,
      createdAt: order.createdAt,
      ...(failureMessage
        ? {
            refunded: order.status === OrderStatus.REFUNDED,
            message: failureMessage,
          }
        : {}),
    };
  }

  /**
   * Helper pemrosesan pesanan yang sudah lunas (PAID).
   * Bertanggung jawab untuk update database, minting NFT tiket di blockchain Sepolia,
   * dan mencatatnya ke tabel ticket_cache.
   */
  async processPaidOrder(order: Order, transactionId?: string | null) {
    if (order.status === OrderStatus.MINTING) {
      return {
        status: 'already_processed',
        message: 'Tiket sedang dicetak on-chain',
      };
    }
    if (order.status === OrderStatus.PAID) {
      const existingTicket = await this.ticketCacheRepository.findOne({
        where: { ordersId: order.id },
      });
      if (existingTicket) {
        return {
          status: 'already_processed',
          message: 'Transaksi sudah diproses sebelumnya',
        };
      }
    }

    // MySQL dulu: claim atomik PENDING -> MINTING (pembayaran tercatat sebelum tx mint dikirim)
    const claimResult = await this.orderRepository.update(
      { id: order.id, status: OrderStatus.PENDING },
      {
        status: OrderStatus.MINTING,
        midtransTransactionId:
          transactionId || order.midtransTransactionId || null,
      },
    );
    if (!claimResult.affected) {
      return {
        status: 'already_processed',
        message: 'Transaksi sudah diproses atau sedang diproses',
      };
    }
    order.status = OrderStatus.MINTING;
    order.midtransTransactionId =
      transactionId || order.midtransTransactionId || null;

    // Pastikan relasi customer (beserta user) dan ticketCategory tersedia jika order belum di-load secara lengkap
    if (!order.customer?.user || !order.ticketCategory?.event) {
      const fullOrder = await this.orderRepository.findOne({
        where: { id: order.id },
        relations: {
          customer: { user: true },
          ticketCategory: { event: true },
        },
      });
      if (fullOrder) {
        order.customer = fullOrder.customer;
        order.ticketCategory = fullOrder.ticketCategory;
      }
    }

    let sentHash: `0x${string}` | null = null;
    try {
      console.log(
        `[TicketsService] Memulai minting on-chain untuk order #${order.id}...`,
      );
      // Tanpa retry: retry bisa mencetak tiket kedua kalau tx pertama sebenarnya lolos
      const mintResult = await this.mintTicket(
        {
          walletAddress: order.customer.walletAddress!,
          // ID event di kontrak, bukan events.id MySQL
          eventId: Number(order.ticketCategory.event.onChainEventId),
          categoryId: Number(order.ticketCategory.id),
          quantity: order.amount,
        },
        (hash) => {
          sentHash = hash;
          return this.orderRepository.update(
            { id: order.id },
            { txHash: hash },
          );
        },
      );
      await this.finalizeMint(order, mintResult);

      return {
        status: 'success',
        message:
          'Pembayaran sukses dan tiket telah dicetak dan dapat dilihat secara on-chain',
        orderId: order.id,
        mintResult,
      };
    } catch (err: any) {
      console.error('Minting on-chain gagal setelah pembayaran karena ', err);
      const reason = err?.message || 'Minting on-chain gagal';
      // Transaksi belum terkirim -> pasti tidak ada tiket, aman refund.
      // Sudah terkirim -> hasilnya ditentukan blockchain, bukan oleh error di sini.
      const result = sentHash
        ? await this.settleSentMint(order, sentHash, reason)
        : await this.refundPaidOrder(order, reason);
      return { ...result, error: err?.message };
    }
  }

  // Mint sukses on-chain: simpan tiket ke ticket_cache, lalu MINTING -> PAID.
  // Aman dipanggil ulang: tokenId adalah primary key dan status hanya berpindah sekali.
  private async finalizeMint(
    order: Order,
    mint: { txHash: string; tokenId: number; seatNumber: number | null },
  ) {
    await this.ticketCacheRepository.save({
      tokenId: mint.tokenId,
      ownerWallet: order.customer.walletAddress!.toLowerCase(),
      originalPrice: Number(order.ticketCategory.price),
      used: 0,
      syncedAt: new Date(),
      eventsId: order.ticketCategory.eventsId,
      ordersId: order.id,
      seatNumber: mint.seatNumber,
    });
    const finalized = await this.orderRepository.update(
      { id: order.id, status: OrderStatus.MINTING },
      { status: OrderStatus.PAID, txHash: mint.txHash },
    );
    order.status = OrderStatus.PAID;
    order.txHash = mint.txHash;
    if (!finalized.affected) return; // sudah difinalkan proses lain, jangan kirim nota dua kali

    this.notificationsService?.notify(
      { customerId: order.customersId },
      {
        type: NotificationType.PURCHASE_SUCCESS,
        title: 'Pembelian tiket berhasil',
        message: `Tiket ${order.ticketCategory.name ?? 'event'} #${mint.tokenId} sudah dicetak ke dompetmu.`,
        link: '/dashboard/tickets',
        referenceId: order.id,
      },
    );
    this.sendPurchaseReceipt('Pembelian Tiket', order.id, {
      orderId: order.id,
      ticketPrice: Number(order.totalPrice) - Number(order.adminFee),
      adminFee: Number(order.adminFee),
      tokenId: mint.tokenId,
      txHash: mint.txHash,
    });
  }

  // Tentukan nasib order yang transaksi mint-nya SUDAH terkirim, berdasarkan receipt di blockchain:
  // revert -> refund, sukses -> finalkan, belum diketahui -> tetap MINTING (dicek lagi di getUserTickets).
  private async settleSentMint(
    order: Order,
    hash: `0x${string}`,
    reason: string,
  ) {
    const receipt = await this.publicClient
      .getTransactionReceipt({ hash })
      .catch(() => null);
    if (receipt?.status === 'reverted') {
      return this.refundPaidOrder(order, reason);
    }
    if (receipt) {
      try {
        await this.finalizeMint(
          order,
          this.readMintReceipt(hash, receipt.logs),
        );
        return {
          status: 'success',
          orderId: order.id,
          message: 'Tiket telah dicetak on-chain',
        };
      } catch (err) {
        console.error(
          `[TicketsService] Mint order ${order.id} sukses on-chain tapi gagal disimpan:`,
          err,
        );
      }
    }
    return {
      status: 'pending_confirmation',
      orderId: order.id,
      message:
        'Pembayaran diterima, hasil pencetakan tiket sedang dipastikan di blockchain.',
    };
  }

  // Kirim nota pembelian ke email pembeli. Tidak di-await supaya webhook Midtrans tidak menunggu SMTP,
  // dan kegagalan email tidak mengubah status order yang sudah final.
  private sendPurchaseReceipt(
    kind: PurchaseReceipt['kind'],
    sourceOrderId: string | null, // order mint awal (sumber event & kategori); null = cari dari ticket_cache
    receipt: Pick<
      PurchaseReceipt,
      'orderId' | 'ticketPrice' | 'adminFee' | 'tokenId' | 'txHash'
    >,
    buyerWallet?: string, // resale: pembeli = pemilik dompet baru, bukan pemesan order awal
  ): void {
    const mailService = this.mailService;
    if (!mailService) return;
    void (async () => {
      const orderId =
        sourceOrderId ??
        (
          await this.ticketCacheRepository.findOne({
            where: { tokenId: receipt.tokenId! },
          })
        )?.ordersId;
      if (!orderId) return;
      const source = await this.orderRepository.findOne({
        where: { id: orderId },
        relations: {
          customer: { user: true },
          ticketCategory: { event: true },
        },
      });
      const buyer = buyerWallet
        ? await this.customerRepository.findOne({
            where: { walletAddress: buyerWallet },
            relations: { user: true },
          })
        : source?.customer;
      const event = source?.ticketCategory?.event;
      if (!buyer?.user?.email || !source || !event) return;
      await mailService.sendPurchaseReceiptEmail(
        buyer.user.email,
        buyer.user.name,
        {
          kind,
          ...receipt,
          eventName: event.eventName,
          categoryName: source.ticketCategory.name,
          venue: event.venueLocation,
          startDate: event.startDate,
        },
      );
    })().catch((err) =>
      console.error('[TicketsService] Gagal mengirim nota pembelian:', err),
    );
  }

  // Refund order reguler yang uangnya sudah masuk tapi tiketnya tidak bisa diberikan,
  // lalu tandai REFUNDED (atau FAILED kalau refund gagal → proses manual) dan kabari pembeli.
  private async refundPaidOrder(order: Order, reason: string) {
    const refundAmount = Number(order.totalPrice);
    const refundResult = await this.refundMidtransTransaction(
      order.id,
      refundAmount,
      reason,
    );

    order.status = refundResult.refunded
      ? OrderStatus.REFUNDED
      : OrderStatus.FAILED;
    await this.orderRepository.save(order);

    this.notificationsService?.notify(
      { customerId: order.customersId },
      {
        type: NotificationType.PURCHASE_REFUNDED,
        title: refundResult.refunded
          ? 'Dana pembelian dikembalikan'
          : 'Pengembalian dana diproses manual',
        message: refundResult.refunded
          ? `Tiket untuk pesanan ${order.id.slice(0, 8)} gagal diterbitkan. Dana Rp${refundAmount.toLocaleString('id-ID')} sudah dikembalikan otomatis.`
          : `Tiket untuk pesanan ${order.id.slice(0, 8)} gagal diterbitkan. Pengembalian dana Rp${refundAmount.toLocaleString('id-ID')} sedang diproses manual.`,
        link: '/dashboard/orders',
        // Refund FAILED bisa dicoba ulang lewat webhook berikutnya; status ikut di referensi supaya
        // notifikasi "berhasil dikembalikan" tetap muncul setelah notifikasi "diproses manual"
        referenceId: `${order.id}:${order.status}`,
      },
    );

    const buyerEmail = order.customer?.user?.email;
    const buyerName = order.customer?.user?.name || 'Pelanggan';
    if (buyerEmail && this.mailService) {
      try {
        await this.mailService.sendTransactionFailedEmail(
          buyerEmail,
          buyerName,
          order.id,
          refundAmount,
          refundResult.refunded,
        );
      } catch (mailErr) {
        console.error(
          '[TicketsService] Gagal mengirim email notifikasi transaksi gagal:',
          mailErr,
        );
      }
    }

    const failureMessage = refundResult.refunded
      ? 'Transaksi Gagal — Dana Anda telah dikembalikan otomatis.'
      : 'Transaksi Gagal — Pengembalian dana sedang diproses manual.';

    return {
      status: refundResult.refunded ? 'refunded' : 'failed',
      orderId: order.id,
      refunded: refundResult.refunded,
      message: failureMessage,
    };
  }

  async handleMidtransWebhook(payload: any) {
    // buat serverKey dulu sesuai dokumentasi Midtrans
    const serverKey = this.configService.get<string>('MIDTRANS_SERVER_KEY');
    if (!serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY belum dikonfigurasi di file .env');
    }

    // Susun parameter menjadi sebuah payload
    const {
      order_id,
      status_code,
      gross_amount,
      signature_key,
      transaction_status,
      fraud_status,
    } = payload;

    // Verifikasi keaslian webhook menggunakan SHA-512
    const crypto = await import('crypto'); // buat secure hash
    const signaturePayload = `${order_id}${status_code}${gross_amount}${serverKey}`;
    const calculatedSignature = crypto
      .createHash('sha512')
      .update(signaturePayload)
      .digest('hex');

    if (signature_key !== calculatedSignature) {
      throw new BadRequestException('Signature key Midtrans tidak valid');
    }

    // Handle tombol 'Test Notificiation URL' buat dashboard simulator biar ga error
    if (
      order_id &&
      typeof order_id === 'string' &&
      order_id.startsWith('payment_notif_test_')
    ) {
      return {
        status: 'test_success',
        message: 'Midtrans test notification verified',
      };
    }

    // Cabang khusus kalau yg dibayar adalah tiket Pasar Sekunder (order_id diawali 'RESALE-')
    if (typeof order_id === 'string' && order_id.startsWith('RESALE-')) {
      return this.handleResaleWebhook(
        order_id,
        transaction_status,
        fraud_status,
        payload.transaction_id || null,
        Number(gross_amount), // sudah tervalidasi signature di atas
      );
    }

    // Ambil data order dari Database beserta relasinya
    const order = await this.orderRepository.findOne({
      where: {
        id: order_id,
      },
      relations: {
        customer: { user: true },
        ticketCategory: true,
      },
    });

    if (!order) {
      console.warn(
        `[TicketsService] Webhook diabaikan: Order #${order_id} tidak ditemukan di database lokal`,
      );
      return {
        status: 'ignored_order_not_found',
        orderId: order_id,
        message: 'Order tidak ditemukan di database lokal',
      };
    }

    // Proteksi idempotensi : biar ga ada double minting jika webhook terkirim 2x
    if (
      order.status === OrderStatus.PAID ||
      order.status === OrderStatus.MINTING
    ) {
      return {
        status: 'already_processed',
        message: 'Transaksi sudah diproses sebelumnya',
      };
    }

    // Re-check status pembayaran dari Midtrans
    // 'settlement' digunakan untuk QRIS / VA / E-Wallet
    // 'capture' dan 'fraud_status === 'accept' digunakan untuk Kartu Kredit / Debit
    const isPaymentSuccess =
      transaction_status === 'settlement' ||
      (transaction_status === 'capture' && fraud_status === 'accept');

    // Uang masuk untuk order yang sudah batal/gagal (reservasi kuota sudah dilepas):
    // processPaidOrder hanya meng-claim order PENDING, jadi tanpa ini uang tertahan tanpa tiket.
    // Order FAILED karena refund sebelumnya gagal ikut dicoba ulang; refund_key deterministik cegah dobel.
    if (
      isPaymentSuccess &&
      (order.status === OrderStatus.CANCELLED ||
        order.status === OrderStatus.FAILED)
    ) {
      return this.refundPaidOrder(
        order,
        `Pembayaran masuk untuk order berstatus ${order.status}`,
      );
    }

    if (isPaymentSuccess) {
      return this.processPaidOrder(order, payload.transaction_id || null);
    } else if (['cancel', 'expire', 'deny'].includes(transaction_status)) {
      await this.cancelUnpaidOrder(order, payload.transaction_id);

      return {
        status: 'cancelled_or_failed',
        orderId: order_id,
        message: `Transaksi berstatus ${order.status}`,
      };
    }

    return {
      status: 'pending',
      orderId: order_id,
      message: `Transaksi berstatus ${transaction_status}, menunggu pembayaran`,
    };
  }

  // Mengambil seluruh order transaksi milik pembeli berdasarkan alamat dompet
  async getMyOrders(walletAddress: string) {
    const customer = await this.customerRepository.findOne({
      where: { walletAddress },
    });

    if (!customer) {
      return [];
    }

    const orders = await this.orderRepository.find({
      where: { customersId: customer.id },
      relations: {
        customer: true,
        ticketCategory: {
          event: true,
        },
      },
      order: { createdAt: 'DESC' },
    });

    for (const order of orders) {
      if (order.status === OrderStatus.PENDING) {
        await this.reconcileMidtransOrder(order);
      }
    }

    return orders;
  }

  // ===========================================================================
  // FITUR PASAR SEKUNDER (RESALE MARKETPLACE - ANTI SCALPING)
  // ===========================================================================

  // 1. Daftarkan tiket ke Pasar Sekunder (harga jual otomatis dikunci = originalPrice)
  async listTicketForResale(tokenId: number, sellerWallet: string) {
    return this.withTicketLock(tokenId, async () => {
      const sellerLower = sellerWallet.trim().toLowerCase();

      // Cek dulu data tiket langsung dari smart contract Sepolia
      const onChainTicket = await this.getTicket(tokenId);

      // Pastikan yang request jual beneran pemilik sah tiket di blockchain
      if (onChainTicket.owner.toLowerCase() !== sellerLower) {
        throw new BadRequestException(
          'Validasi gagal: Anda bukan pemilik sah tiket ini',
        );
      }

      // Tiket yang sudah di-scan masuk venue ga boleh dijual lagi
      if (onChainTicket.used) {
        throw new BadRequestException(
          'Validasi gagal: Tiket sudah pernah digunakan dan tidak bisa dijual',
        );
      }

      // Cegah duplikasi listing untuk tokenId yang sama
      const existingListing = await this.resaleListingRepository.findOne({
        where: [
          { ticketCacheTokenId: tokenId, status: ResaleStatus.PENDING },
          { ticketCacheTokenId: tokenId, status: ResaleStatus.ACTIVE },
          { ticketCacheTokenId: tokenId, status: ResaleStatus.LOCKED },
          { ticketCacheTokenId: tokenId, status: ResaleStatus.CANCELLING },
          { ticketCacheTokenId: tokenId, status: ResaleStatus.TRANSFERRING },
        ],
      });
      if (existingListing) {
        throw new BadRequestException(
          'Tiket ini sudah terdaftar di pasar sekunder.',
        );
      }

      // Pastikan data tiket sudah ada di tabel ticket_cache MySQL (karena resale_listings punya FK ke ticket_cache)
      const cache = await this.ticketCacheRepository.findOne({
        where: { tokenId },
      });
      if (!cache) {
        throw new BadRequestException(
          'Data tiket belum tersinkron. Buka halaman Tiket Saya lalu coba lagi.',
        );
      }

      // MySQL dulu: simpan listing PENDING dengan lockedPrice = originalPrice (Zero-Markup Price Lock)
      const listing = this.resaleListingRepository.create({
        id: crypto.randomUUID(), // generate UUID unik karena 1 tiket bisa dijual berkali-kali
        sellerWallet: sellerLower,
        lockedPrice: onChainTicket.originalPrice,
        status: ResaleStatus.PENDING,
        listedAt: new Date(),
        ticketCacheTokenId: tokenId,
        buyerWallet: null,
        adminFee: null,
        buyerMidtransTransactionId: null,
      });
      await this.resaleListingRepository.save(listing);

      // Baru kirim transaksi listTicket(tokenId, seller) ke MarketplaceContract via relayer admin
      console.log(
        `[TicketsService] Mendaftarkan resale tokenId #${tokenId} milik ${sellerLower} ke Sepolia...`,
      );
      let hash: `0x${string}`;
      try {
        hash = await this.walletClient.writeContract({
          address: this.marketplaceAddress,
          abi: MARKETPLACE_CONTRACT_ABI,
          functionName: 'listTicket',
          args: [BigInt(tokenId), sellerLower as `0x${string}`],
        });
        await this.waitForSuccess(hash);
      } catch (txError) {
        // Listing tetap tercatat sebagai FAILED; penjual bisa listing ulang
        listing.status = ResaleStatus.FAILED;
        await this.resaleListingRepository.save(listing);
        throw txError;
      }

      listing.status = ResaleStatus.ACTIVE;
      await this.resaleListingRepository.save(listing);

      this.notificationsService?.notify(
        { wallet: sellerLower },
        {
          type: NotificationType.RESALE_LISTED,
          title: 'Tiket tampil di pasar resale',
          message: `Tiket #${tokenId} dijual seharga Rp${Number(listing.lockedPrice).toLocaleString('id-ID')} (sama dengan harga awal).`,
          link: '/dashboard/tickets',
          referenceId: listing.id,
        },
      );

      return {
        success: true,
        listingId: listing.id,
        tokenId,
        lockedPrice: listing.lockedPrice,
        txHash: hash,
      };
    });
  }

  // 2. Batalkan listing tiket yang sedang dijual di Pasar Sekunder
  async cancelResaleListing(tokenId: number, sellerWallet: string) {
    return this.withTicketLock(tokenId, async () => {
      // Cari listing ACTIVE atau LOCKED untuk tokenId tersebut
      const listing = await this.resaleListingRepository.findOne({
        where: [
          { ticketCacheTokenId: tokenId, status: ResaleStatus.ACTIVE },
          { ticketCacheTokenId: tokenId, status: ResaleStatus.LOCKED },
        ],
      });

      if (!listing) {
        throw new BadRequestException(
          'Listing aktif untuk tiket ini tidak ditemukan',
        );
      }

      // Tolak pembatalan jika sedang dalam masa reservasi pembayaran pembeli yang belum kedaluwarsa
      if (
        listing.status === ResaleStatus.LOCKED &&
        listing.lockedUntil &&
        listing.lockedUntil > new Date()
      ) {
        throw new BadRequestException(
          'Listing sedang dalam proses pembayaran oleh pembeli dan tidak dapat dibatalkan saat ini.',
        );
      }

      // Pastikan yang membatalkan adalah penjual aslinya
      if (
        listing.sellerWallet.toLowerCase() !== sellerWallet.trim().toLowerCase()
      ) {
        throw new BadRequestException(
          'Hanya penjual asli yang dapat membatalkan listing ini',
        );
      }

      // MySQL dulu: tandai CANCELLING supaya listing tidak bisa dibeli selama tx berjalan
      const previousStatus = listing.status;
      listing.status = ResaleStatus.CANCELLING;
      await this.resaleListingRepository.save(listing);

      // Baru panggil cancelListing(tokenId) di MarketplaceContract Sepolia
      console.log(
        `[TicketsService] Membatalkan listing resale tokenId #${tokenId} di Sepolia...`,
      );
      let hash: `0x${string}`;
      try {
        hash = await this.walletClient.writeContract({
          address: this.marketplaceAddress,
          abi: MARKETPLACE_CONTRACT_ABI,
          functionName: 'cancelListing',
          args: [BigInt(tokenId)],
        });
        await this.waitForSuccess(hash);
      } catch (txError) {
        // Listing masih aktif on-chain: kembalikan status agar penjual bisa batalkan ulang
        listing.status = previousStatus;
        await this.resaleListingRepository.save(listing);
        throw txError;
      }

      // Update status di MySQL jadi CANCELLED dan bersihkan sisa field lock jika ada
      listing.status = ResaleStatus.CANCELLED;
      listing.lockedUntil = null;
      listing.buyerWallet = null;
      listing.adminFee = null;
      listing.buyerMidtransTransactionId = null;
      await this.resaleListingRepository.save(listing);

      this.notificationsService?.notify(
        { wallet: listing.sellerWallet },
        {
          type: NotificationType.RESALE_CANCELLED,
          title: 'Listing resale dibatalkan',
          message: `Tiket #${tokenId} ditarik dari pasar resale dan tetap ada di dompetmu.`,
          link: '/dashboard/tickets',
          referenceId: listing.id,
        },
      );

      return {
        success: true,
        tokenId,
        status: listing.status,
        txHash: hash,
      };
    });
  }

  // 3. Ambil seluruh daftar tiket resale yang sedang ACTIVE untuk halaman katalog /dashboard/resale
  // Listing SOLD milik penjual yang popup-nya belum pernah dilihat
  async getUnseenSoldListings(sellerWallet: string) {
    return this.resaleListingRepository.find({
      where: {
        sellerWallet: sellerWallet.trim().toLowerCase(),
        status: ResaleStatus.SOLD,
        sellerNotifiedAt: IsNull(),
      },
      relations: { ticketCache: { event: true } },
      order: { listedAt: 'ASC' },
    });
  }

  // Tandai popup "tiket terjual" sudah dilihat; hanya milik penjual itu sendiri
  async markSoldListingsSeen(sellerWallet: string, listingIds: string[]) {
    if (!Array.isArray(listingIds) || listingIds.length === 0) {
      return { updated: 0 };
    }
    const result = await this.resaleListingRepository.update(
      {
        id: In(listingIds),
        sellerWallet: sellerWallet.trim().toLowerCase(),
        status: ResaleStatus.SOLD,
      },
      { sellerNotifiedAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async getActiveResaleListings() {
    const now = new Date();
    // Tampilkan yang ACTIVE, atau yang LOCKED tapi batas waktu reservasi (lockedUntil) sudah kedaluwarsa
    return this.resaleListingRepository
      .createQueryBuilder('listing')
      .leftJoinAndSelect('listing.ticketCache', 'ticketCache')
      .leftJoinAndSelect('ticketCache.event', 'event')
      .where(
        '(listing.status = :active OR (listing.status = :locked AND listing.lockedUntil < :now))',
        { active: ResaleStatus.ACTIVE, locked: ResaleStatus.LOCKED, now },
      )
      .andWhere('event.startDate > :now', { now })
      .orderBy('listing.listedAt', 'DESC')
      .getMany();
  }

  // 3b. Ambil detail 1 tiket resale berdasarkan listingId
  async getResaleListingDetail(listingId: string) {
    const listing = await this.resaleListingRepository.findOne({
      where: { id: listingId },
      relations: {
        ticketCache: {
          event: true,
        },
      },
    });
    if (!listing) {
      throw new NotFoundException(
        'Tiket resale tidak ditemukan atau sudah tidak aktif.',
      );
    }
    return listing;
  }

  // 4. Buat transaksi Midtrans Snap saat pembeli baru klik "Beli Tiket Resale"
  async createResaleSnapTransaction(listingId: string, buyerWallet: string) {
    const preListing = await this.resaleListingRepository.findOne({
      where: { id: listingId },
    });
    if (!preListing) {
      throw new BadRequestException(
        'Tiket resale sudah laku atau tidak tersedia',
      );
    }

    const tokenId = preListing.ticketCacheTokenId;

    return this.withTicketLock(tokenId, async () => {
      const buyerLower = buyerWallet.trim().toLowerCase();

      const {
        buyerCustomer,
        ticketPrice,
        totalAdminFee,
        grossAmount,
        midtransOrderId,
        eventName,
        ticketTokenId,
      } = await this.orderRepository.manager.transaction(async (manager) => {
        // 1. Kunci baris Customer pembeli terlebih dahulu (tanpa join)
        const customer = await manager
          .createQueryBuilder(Customer, 'c')
          .setLock('pessimistic_write')
          .where('LOWER(c.walletAddress) = :buyerLower', { buyerLower })
          .getOne();

        if (!customer) {
          throw new BadRequestException('Customer pembeli tidak ditemukan');
        }

        // 2. Kunci baris ResaleListing kedua (tanpa join)
        const listing = await manager
          .createQueryBuilder(ResaleListing, 'rl')
          .setLock('pessimistic_write')
          .where('rl.id = :listingId', { listingId })
          .getOne();

        if (
          !listing ||
          (listing.status !== ResaleStatus.ACTIVE &&
            listing.status !== ResaleStatus.LOCKED)
        ) {
          throw new BadRequestException(
            'Tiket resale sudah laku atau tidak tersedia',
          );
        }

        const now = new Date();
        const isLockedByOther =
          listing.status === ResaleStatus.LOCKED &&
          listing.lockedUntil &&
          listing.lockedUntil > now;

        if (isLockedByOther) {
          throw new BadRequestException(
            'Tiket resale sedang dalam proses pembayaran oleh pembeli lain. Silakan coba beberapa saat lagi.',
          );
        }

        if (listing.sellerWallet.toLowerCase() === buyerLower) {
          throw new BadRequestException(
            'Anda tidak dapat membeli tiket yang Anda jual sendiri',
          );
        }

        const ticketCache = await manager.findOne(TicketCache, {
          where: { tokenId: listing.ticketCacheTokenId },
          relations: { event: true },
        });
        if (!ticketCache) {
          throw new BadRequestException('Data tiket resale tidak ditemukan');
        }
        // Sama dengan syarat EventAlreadyPassed di MarketplaceContract, dicek sebelum pembeli membayar
        if (new Date(ticketCache.event?.startDate) <= now) {
          throw new BadRequestException(
            'Event sudah dimulai atau selesai, tiket resale tidak dapat dibeli lagi.',
          );
        }

        // 3. Validasi 1 dompet maksimal 1 tiket per event across ticket_cache, orders, & resale_listings
        await this.assertWalletEligibleForEvent(
          manager,
          buyerLower,
          customer.id,
          ticketCache.eventsId,
        );

        const lockedTicketPrice = Math.round(Number(listing.lockedPrice));
        const calcAdminFee = getAdminFee(lockedTicketPrice);
        const calcGrossAmount = lockedTicketPrice + calcAdminFee;

        const orderId = `RESALE-${listing.ticketCacheTokenId}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

        listing.status = ResaleStatus.LOCKED;
        listing.lockedUntil = new Date(Date.now() + RESERVATION_TTL_MS);
        listing.buyerWallet = buyerLower;
        listing.adminFee = calcAdminFee;
        listing.buyerMidtransTransactionId = orderId;
        await manager.save(listing);

        return {
          buyerCustomer: customer,
          ticketPrice: lockedTicketPrice,
          totalAdminFee: calcAdminFee,
          grossAmount: calcGrossAmount,
          midtransOrderId: orderId,
          eventName: ticketCache.event?.eventName || 'Tiket',
          ticketTokenId: listing.ticketCacheTokenId,
        };
      });

      const customerWithUser = buyerCustomer.user
        ? buyerCustomer
        : await this.customerRepository.findOne({
            where: { id: buyerCustomer.id },
            relations: { user: true },
          });

      try {
        const response = await this.midtransRequest(
          'https://app.sandbox.midtrans.com/snap/v1/transactions',
          {
            transaction_details: {
              order_id: midtransOrderId,
              gross_amount: grossAmount,
            },
            // Tutup loket bayar sebelum lock listing habis dan bisa diambil pembeli lain
            expiry: { unit: 'minutes', duration: PAYMENT_EXPIRY_MINUTES },
            item_details: [
              {
                id: `RESALE-TOKEN-${ticketTokenId}`,
                price: ticketPrice,
                quantity: 1,
                name: `Resale ${eventName} (#${ticketTokenId})`.slice(0, 50),
              },
              {
                id: 'FEE-ADMIN-RESALE',
                price: totalAdminFee,
                quantity: 1,
                name: 'Biaya Layanan & Subsidi Gas',
              },
            ],
            customer_details: {
              first_name: customerWithUser?.user?.name || 'Pelanggan',
              email: customerWithUser?.user?.email || 'customer@example.com',
            },
          },
        );

        const data = await response.json();
        if (!response.ok) {
          console.error('Midtrans Resale Snap Error:', data);
          throw new BadRequestException(
            data.error_message ||
              'Gagal membuat token Snap Midtrans untuk resale',
          );
        }

        return {
          token: data.token,
          redirectUrl: data.redirect_url,
          orderId: midtransOrderId,
          grossAmount,
        };
      } catch (snapErr) {
        await this.resaleListingRepository.update(
          {
            id: listingId,
            status: ResaleStatus.LOCKED,
            buyerMidtransTransactionId: midtransOrderId,
          },
          {
            status: ResaleStatus.ACTIVE,
            lockedUntil: null,
            buyerWallet: null,
            adminFee: null,
            buyerMidtransTransactionId: null,
          },
        );
        throw snapErr;
      }
    });
  }

  // Refund pembayaran resale yang masuk setelah reservasinya tidak berlaku lagi.
  // Aman dipanggil ulang oleh webhook duplikat: refund_key deterministik (REFUND-<orderId>).
  private async refundOrphanResalePayment(
    midtransOrderId: string,
    grossAmount: number,
    reason: string,
  ) {
    console.warn(
      `[TicketsService] Pembayaran resale #${midtransOrderId} masuk tanpa reservasi valid, refund otomatis: ${reason}`,
    );
    const refundResult = await this.refundMidtransTransaction(
      midtransOrderId,
      grossAmount,
      reason,
    );

    const status = refundResult.refunded ? 'refunded' : 'failed';
    const message = refundResult.refunded
      ? 'Transaksi Gagal — Tiket sudah tidak tersedia, dana Anda telah dikembalikan otomatis.'
      : 'Transaksi Gagal — Tiket sudah tidak tersedia, pengembalian dana sedang diproses manual.';

    this.failedResaleOrders.set(midtransOrderId, {
      status,
      message,
      amount: grossAmount,
    });

    return {
      status,
      orderId: midtransOrderId,
      refunded: refundResult.refunded,
      message,
      error: refundResult.refunded ? undefined : refundResult.detail,
    };
  }

  // Cek hasil executeResale langsung di blockchain sebelum memutuskan refund
  private async getResaleOutcome(
    tokenId: number,
    buyerWallet: string,
    hash: `0x${string}` | null,
  ): Promise<'transferred' | 'failed' | 'unknown'> {
    const owner = await this.getTicket(tokenId)
      .then((t) => t.owner.toLowerCase())
      .catch(() => null);
    if (owner === buyerWallet.toLowerCase()) return 'transferred';
    if (!hash) return owner ? 'failed' : 'unknown';

    const receipt = await this.publicClient
      .getTransactionReceipt({ hash })
      .catch(() => null);
    if (!receipt) return 'unknown';
    return receipt.status === 'success' ? 'transferred' : 'failed';
  }

  // NFT sudah pindah on-chain: catat pemilik baru, lalu TRANSFERRING -> SOLD.
  // Pemilik ditulis lebih dulu supaya kegagalan di tengah tetap TRANSFERRING dan bisa dipulihkan.
  private async finalizeResale(
    listing: ResaleListing,
    hash: `0x${string}` | null,
  ) {
    const buyerWalletLower = listing.buyerWallet!.toLowerCase();
    const midtransOrderId = listing.buyerMidtransTransactionId!;

    await this.ticketCacheRepository.update(
      { tokenId: listing.ticketCacheTokenId },
      { ownerWallet: buyerWalletLower, syncedAt: new Date() },
    );

    // Catat dana bersih penjual (simulasi, tanpa pencairan)
    const soldPrice = Math.round(Number(listing.lockedPrice));
    listing.status = ResaleStatus.SOLD;
    listing.sellerFee = getAdminFee(soldPrice);
    listing.sellerProceeds = Math.max(0, soldPrice - listing.sellerFee);
    await this.resaleListingRepository.save(listing);

    this.sendPurchaseReceipt(
      'Pembelian Resale',
      null,
      {
        orderId: midtransOrderId,
        ticketPrice: soldPrice,
        adminFee: Number(listing.adminFee) || 0,
        tokenId: listing.ticketCacheTokenId,
        txHash: hash,
      },
      buyerWalletLower,
    );
    this.notificationsService?.notify(
      { wallet: listing.sellerWallet },
      {
        type: NotificationType.RESALE_SOLD,
        title: 'Tiket resale terjual',
        message: `Tiket #${listing.ticketCacheTokenId} terjual Rp${soldPrice.toLocaleString('id-ID')}. Dana bersih setelah biaya admin: Rp${listing.sellerProceeds.toLocaleString('id-ID')}.`,
        link: '/dashboard/tickets',
        referenceId: listing.id,
      },
    );
    this.notificationsService?.notify(
      { wallet: buyerWalletLower },
      {
        type: NotificationType.RESALE_PURCHASED,
        title: 'Pembelian tiket resale berhasil',
        message: `Tiket #${listing.ticketCacheTokenId} sudah dipindahkan ke dompetmu.`,
        link: '/dashboard/tickets',
        referenceId: midtransOrderId,
      },
    );

    return {
      status: 'success',
      message:
        'Pembayaran resale sukses dan NFT telah berpindah tangan secara on-chain',
      tokenId: listing.ticketCacheTokenId,
      newOwner: buyerWalletLower,
      txHash: hash,
    };
  }

  // shortcut: hash executeResale tidak disimpan, jadi yang dipulihkan otomatis hanya transfer yang
  // terbukti sukses; kalau NFT belum pindah, listing tetap TRANSFERRING dan perlu dicek manual.
  private async recoverStuckResale(listingId: string, tokenId: number) {
    await this.withTicketLock(tokenId, async () => {
      const listing = await this.resaleListingRepository.findOne({
        where: { id: listingId },
      });
      if (
        listing?.status !== ResaleStatus.TRANSFERRING ||
        !listing.buyerWallet
      ) {
        return;
      }
      const outcome = await this.getResaleOutcome(
        tokenId,
        listing.buyerWallet,
        null,
      );
      if (outcome === 'transferred') await this.finalizeResale(listing, null);
    }).catch((err) =>
      console.error(
        `[TicketsService] Gagal memulihkan resale ${listingId}:`,
        err,
      ),
    );
  }

  // 5. Method buat memproses webhook / rekonsiliasi Midtrans khusus transaksi Pasar Sekunder (RESALE-)
  async handleResaleWebhook(
    midtransOrderId: string,
    transactionStatus: string,
    fraudStatus: string,
    transactionId: string | null,
    grossAmount: number,
  ) {
    const isPaymentSuccess =
      transactionStatus === 'settlement' ||
      (transactionStatus === 'capture' && fraudStatus === 'accept');

    // Pre-read listing untuk resolusi tokenId agar dapat mengunci mutex per-tokenId
    const preListing = await this.resaleListingRepository.findOne({
      where: { buyerMidtransTransactionId: midtransOrderId },
    });

    if (!preListing) {
      // Uang sudah masuk tapi reservasinya sudah tidak ada (mis. lock habis & diambil pembeli lain)
      if (isPaymentSuccess) {
        return this.refundOrphanResalePayment(
          midtransOrderId,
          grossAmount,
          'Reservasi listing resale sudah tidak berlaku',
        );
      }
      console.warn(
        `[TicketsService] Resale webhook diabaikan: Order #${midtransOrderId} tidak ditemukan di database lokal`,
      );
      return {
        status: 'ignored_resale_order_not_found',
        orderId: midtransOrderId,
        message: 'Resale order tidak ditemukan di database lokal',
      };
    }

    return this.withTicketLock(preListing.ticketCacheTokenId, async () => {
      // Re-read listing di dalam lock agar state selalu segar dan bebas race condition
      const listing = await this.resaleListingRepository.findOne({
        where: { buyerMidtransTransactionId: midtransOrderId },
      });

      if (!listing) {
        if (isPaymentSuccess) {
          return this.refundOrphanResalePayment(
            midtransOrderId,
            grossAmount,
            'Reservasi listing resale sudah tidak berlaku',
          );
        }
        return {
          status: 'ignored_resale_order_not_found',
          orderId: midtransOrderId,
          message: 'Resale order tidak ditemukan di database lokal',
        };
      }

      // Proteksi idempotensi: kalau sudah SOLD / sedang ditransfer jangan dieksekusi 2x
      if (
        listing.status === ResaleStatus.SOLD ||
        listing.status === ResaleStatus.TRANSFERRING
      ) {
        return {
          status: 'already_processed',
          message: 'Transaksi resale sudah diproses sebelumnya',
        };
      }

      // Guard status: hanya proses listing yang benar-benar sedang LOCKED dengan buyerWallet valid
      if (listing.status !== ResaleStatus.LOCKED || !listing.buyerWallet) {
        if (isPaymentSuccess) {
          return this.refundOrphanResalePayment(
            midtransOrderId,
            grossAmount,
            `Listing resale berstatus ${listing.status}, tidak bisa dibeli`,
          );
        }
        return {
          status: 'ignored_resale_invalid_state',
          orderId: midtransOrderId,
          message: `Status listing resale (${listing.status}) tidak valid untuk diproses`,
        };
      }

      if (isPaymentSuccess) {
        const buyerWalletLower = listing.buyerWallet.toLowerCase();
        // MySQL dulu: tandai TRANSFERRING sebelum executeResale dikirim
        listing.status = ResaleStatus.TRANSFERRING;
        listing.lockedUntil = null;
        await this.resaleListingRepository.save(listing);
        let hash: `0x${string}` | null = null;
        try {
          // Eksekusi pemindahan NFT on-chain dari penjual ke pembeli baru via MarketplaceContract.executeResale
          console.log(
            `[TicketsService] Mengeksekusi executeResale untuk tokenId #${listing.ticketCacheTokenId} ke ${buyerWalletLower}...`,
          );
          // Yang diulang hanya PENGIRIMAN. Setelah punya hash, transaksi tidak pernah dikirim lagi.
          hash = await this.executeWithRetry(() =>
            this.walletClient.writeContract({
              address: this.marketplaceAddress,
              abi: MARKETPLACE_CONTRACT_ABI,
              functionName: 'executeResale',
              args: [
                BigInt(listing.ticketCacheTokenId),
                buyerWalletLower as `0x${string}`,
              ],
            }),
          );
          await this.waitForSuccess(hash!);
          return await this.finalizeResale(listing, hash);
        } catch (err: any) {
          console.error(
            'Eksekusi executeResale on-chain gagal setelah pembayaran:',
            err,
          );
          // Jangan refund sebelum blockchain memastikan NFT tidak pindah
          const outcome = await this.getResaleOutcome(
            listing.ticketCacheTokenId,
            buyerWalletLower,
            hash,
          );
          if (outcome === 'transferred') {
            try {
              return await this.finalizeResale(listing, hash);
            } catch (saveErr) {
              console.error(
                `[TicketsService] Resale ${listing.id} sukses on-chain tapi gagal disimpan:`,
                saveErr,
              );
            }
          }
          if (outcome !== 'failed') {
            return {
              status: 'pending_confirmation',
              orderId: midtransOrderId,
              message:
                'Pembayaran diterima, perpindahan tiket sedang dipastikan di blockchain.',
            };
          }

          const refundAmount =
            Number(listing.lockedPrice) + (Number(listing.adminFee) || 0);
          const refundResult = await this.refundMidtransTransaction(
            midtransOrderId,
            refundAmount,
            err?.message || 'Eksekusi resale on-chain gagal',
          );

          listing.status = ResaleStatus.ACTIVE;
          listing.lockedUntil = null;
          listing.buyerWallet = null;
          listing.adminFee = null;
          listing.buyerMidtransTransactionId = null;
          await this.resaleListingRepository.save(listing);

          const failureStatus = refundResult.refunded ? 'refunded' : 'failed';
          const failureMessage = refundResult.refunded
            ? 'Transaksi Gagal — Dana Anda telah dikembalikan otomatis.'
            : 'Transaksi Gagal — Pengembalian dana sedang diproses manual.';

          this.failedResaleOrders.set(midtransOrderId, {
            status: failureStatus,
            message: failureMessage,
            amount: refundAmount,
          });

          this.notificationsService?.notify(
            { wallet: buyerWalletLower },
            {
              type: NotificationType.RESALE_PURCHASE_FAILED,
              title: 'Pembelian tiket resale gagal',
              message: refundResult.refunded
                ? `Tiket gagal dipindahkan. Dana Rp${refundAmount.toLocaleString('id-ID')} sudah dikembalikan otomatis.`
                : `Tiket gagal dipindahkan. Pengembalian dana Rp${refundAmount.toLocaleString('id-ID')} sedang diproses manual.`,
              link: '/dashboard/resale',
              referenceId: midtransOrderId,
            },
          );

          if (buyerWalletLower && this.mailService) {
            try {
              const buyerCustomer = await this.customerRepository.findOne({
                where: { walletAddress: buyerWalletLower },
                relations: { user: true },
              });
              const buyerEmail = buyerCustomer?.user?.email;
              const buyerName = buyerCustomer?.user?.name || 'Pelanggan';
              if (buyerEmail) {
                await this.mailService.sendTransactionFailedEmail(
                  buyerEmail,
                  buyerName,
                  midtransOrderId,
                  refundAmount,
                  refundResult.refunded,
                );
              }
            } catch (mailErr) {
              console.error(
                '[TicketsService] Gagal mengirim email notifikasi transaksi resale gagal:',
                mailErr,
              );
            }
          }

          return {
            status: failureStatus,
            orderId: midtransOrderId,
            refunded: refundResult.refunded,
            message: failureMessage,
            error: err?.message,
          };
        }
      } else if (['cancel', 'expire', 'deny'].includes(transactionStatus)) {
        // Kalau pembayaran batal atau kedaluwarsa, buka kembali lock (status kembali ACTIVE)
        this.failedResaleOrders.set(midtransOrderId, {
          status: 'cancelled',
          message: PAYMENT_CANCELLED_MESSAGE,
          amount: Number(listing.lockedPrice) + (Number(listing.adminFee) || 0),
        });
        listing.status = ResaleStatus.ACTIVE;
        listing.lockedUntil = null;
        listing.buyerWallet = null;
        listing.adminFee = null;
        listing.buyerMidtransTransactionId = null;
        await this.resaleListingRepository.save(listing);

        return {
          status: 'resale_payment_cancelled',
          orderId: midtransOrderId,
          message:
            'Pembayaran batal/kedaluwarsa, tiket tetap berstatus ACTIVE di katalog resale',
        };
      }

      return {
        status: 'pending',
        orderId: midtransOrderId,
        message: `Transaksi resale berstatus ${transactionStatus}, menunggu pembayaran`,
      };
    });
  }
}
