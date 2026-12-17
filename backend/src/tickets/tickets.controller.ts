import {
  Controller,
  Post,
  Get,
  Query,
  Body,
  Param,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { InternalApiGuard, Public } from '../common/internal-api-guard';
import { TicketsService } from './tickets.service';
import { MintTicketDto } from './dto/mint-ticket.dto';
import { RedeemTicketDto } from './dto/redeem-ticket.dto';
import { CreateSnapDto } from './dto/create-snap.dto';
import { DualScanVerifyDto } from './dto/dual-scan-verify.dto';
import { ProvisionNfcHceDto } from './dto/provision-nfc-hce.dto';

@UseGuards(InternalApiGuard)
@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}



  // Endpoint untuk menukar tiket NFT di gerbang masuk
  // POST http://localhost:3001/api/tickets/redeem
  @Post('redeem') // pakai post karena kita mau update data
  async redeemTicket(@Body() redeemTicketDto: RedeemTicketDto) {
    return this.ticketsService.redeemTicket(
      redeemTicketDto.tokenId,
      redeemTicketDto.walletAddress,
    );
  }

  // Endpoint Verifikasi Dual-Scan Gerbang Masuk Venue (Dynamic QR + KTP Fisik HMAC-SHA256 vs on-chain)
  // POST http://localhost:3001/api/tickets/verify-dual-scan
  @Post('verify-dual-scan')
  async verifyDualScan(@Body() dto: DualScanVerifyDto) {
    return this.ticketsService.verifyDualScanGate(dto);
  }

  // Endpoint untuk mengambil status spesifik 1 tiket (digunakan untuk auto-update real-time tanpa refresh)
  // GET http://localhost:3001/api/tickets/status/:tokenId
  @Get('status/:tokenId')
  async getTicketStatus(@Param('tokenId', ParseIntPipe) tokenId: number) {
    return this.ticketsService.getTicketStatus(tokenId);
  }

  // Endpoint untuk mengambil semua tiket punya alamat dompet tertentu
  // GET http://localhost:3001/api/tickets/my-tickets/:walletAddress
  @Get('my-tickets/:walletAddress')
  async getUserTickets(@Param('walletAddress') walletAddress: string) {
    return this.ticketsService.getUserTickets(walletAddress);
  }

  // Endpoint polling status pembayaran order
  // GET http://localhost:3001/api/tickets/order-status/:orderId
  @Get('order-status/:orderId')
  async getOrderStatus(@Param('orderId') orderId: string) {
    return this.ticketsService.getOrderStatus(orderId);
  }

  // Endpoint bypass simulasi pembayaran untuk keperluan development / testing cepat
  // POST http://localhost:3001/api/tickets/simulate-pay/:orderId
  @Post('simulate-pay/:orderId')
  async simulatePayment(@Param('orderId') orderId: string) {
    if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
      throw new ForbiddenException(
        'Endpoint simulasi pembayaran dinonaktifkan di lingkungan production.',
      );
    }
    const order = await this.ticketsService.getOrderEntity(orderId);
    return this.ticketsService.processPaidOrder(order, `SIMULATED-${Date.now()}`);
  }

  // Endpoint untuk mengambil detail 1 tiket resale berdasarkan listingId
  // GET http://localhost:3001/api/tickets/resale/detail/:listingId
  @Get('resale/detail/:listingId')
  async getResaleListingDetail(@Param('listingId') listingId: string) {
    return this.ticketsService.getResaleListingDetail(listingId);
  }

  // Endpoint untuk mengambil semua daftar tiket yang sedang dijual di pasar sekunder (ACTIVE)
  // GET http://localhost:3001/api/tickets/resale/active
  // Catatan: ditaruh di atas @Get(':tokenId') supaya kata 'resale' ga dikira angka tokenId oleh NestJS
  @Get('resale/active')
  async getActiveResaleListings() {
    return this.ticketsService.getActiveResaleListings();
  }

  // Endpoint untuk mendaftarkan tiket ke pasar sekunder (harga otomatis dikunci = originalPrice)
  // POST http://localhost:3001/api/tickets/resale/list
  @Post('resale/list') // pakai post karena kita mau kirim transaksi & simpan data listing baru
  async listTicketForResale(
    @Body() body: { tokenId: number; sellerWallet: string },
  ) {
    return this.ticketsService.listTicketForResale(
      Number(body.tokenId),
      body.sellerWallet,
    );
  }

  // Endpoint listing resale yang sudah terjual tapi popup-nya belum dilihat penjual
  // GET http://localhost:3001/api/tickets/resale/sold-unseen/:sellerWallet
  @Get('resale/sold-unseen/:sellerWallet')
  async getUnseenSoldListings(@Param('sellerWallet') sellerWallet: string) {
    return this.ticketsService.getUnseenSoldListings(sellerWallet);
  }

  // Endpoint menandai popup "tiket terjual" sudah dilihat penjual
  // POST http://localhost:3001/api/tickets/resale/sold-seen
  @Post('resale/sold-seen')
  async markSoldListingsSeen(
    @Body() body: { sellerWallet: string; listingIds: string[] },
  ) {
    return this.ticketsService.markSoldListingsSeen(
      body.sellerWallet,
      body.listingIds,
    );
  }

  // Endpoint untuk membatalkan penjualan tiket di pasar sekunder
  // POST http://localhost:3001/api/tickets/resale/cancel
  @Post('resale/cancel')
  async cancelResaleListing(
    @Body() body: { tokenId: number; sellerWallet: string },
  ) {
    return this.ticketsService.cancelResaleListing(
      Number(body.tokenId),
      body.sellerWallet,
    );
  }

  // Endpoint untuk membuat transaksi Midtrans Snap saat pembeli baru mau beli tiket resale
  // POST http://localhost:3001/api/tickets/resale/buy
  @Post('resale/buy')
  async buyResaleTicket(
    @Body() body: { listingId: string; buyerWallet: string },
  ) {
    return this.ticketsService.createResaleSnapTransaction(
      body.listingId,
      body.buyerWallet,
    );
  }

  // Endpoint untuk mengecek status reader NFC lokal (ACS ACR122)
  // GET http://localhost:3001/api/tickets/nfc/status
  @Get('nfc/status')
  getNfcStatus() {
    return this.ticketsService.getNfcStatus();
  }

  // Endpoint untuk membaca & memverifikasi payload tiket dari tag NFC
  // POST http://localhost:3001/api/tickets/nfc/read
  @Post('nfc/read')
  async readTicketFromNfc() {
    return this.ticketsService.readTicketFromNfc();
  }

  // Endpoint untuk memverifikasi payload tag NFC yang dibaca oleh bridge lokal laptop
  // POST http://localhost:3001/api/tickets/nfc/verify-tag
  @Post('nfc/verify-tag')
  async verifyNfcTagPayload(
    @Body() body: { tagUid: string; rawText: string },
  ) {
    return this.ticketsService.verifyNfcTagPayload(body);
  }

  // Endpoint untuk menyiapkan payload HMAC NFC sebelum ditulis oleh bridge lokal laptop
  // POST http://localhost:3001/api/tickets/:tokenId/nfc-prepare-write
  @Post(':tokenId/nfc-prepare-write')
  async prepareNfcWrite(
    @Param('tokenId', ParseIntPipe) tokenId: number,
    @Body()
    body: { tagUid: string; walletAddress?: string; organizerUserId?: number },
  ) {
    return this.ticketsService.prepareNfcWrite(tokenId, body);
  }

  // Endpoint untuk mengonfirmasi penulisan tag NFC dari bridge lokal & menyimpan UID ke cache
  // POST http://localhost:3001/api/tickets/:tokenId/nfc-confirm-write
  @Post(':tokenId/nfc-confirm-write')
  async confirmNfcWrite(
    @Param('tokenId', ParseIntPipe) tokenId: number,
    @Body()
    body: { tagUid: string; walletAddress?: string; organizerUserId?: number },
  ) {
    return this.ticketsService.confirmNfcWrite(tokenId, body);
  }

  // Endpoint untuk menulis payload tiket terenkripsi HMAC ke tag NFC
  // POST http://localhost:3001/api/tickets/:tokenId/nfc-write
  @Post(':tokenId/nfc-write')
  async writeTicketToNfc(
    @Param('tokenId', ParseIntPipe) tokenId: number,
    @Body() body: { walletAddress?: string; organizerUserId?: number },
  ) {
    return this.ticketsService.writeTicketToNfc(tokenId, body);
  }

  // Endpoint untuk memprovision payload HCE NFC HP & mengembalikan deep link
  // POST http://localhost:3001/api/tickets/:tokenId/nfc-hce-provision
  @Post(':tokenId/nfc-hce-provision')
  async provisionNfcHce(
    @Param('tokenId', ParseIntPipe) tokenId: number,
    @Body() body: ProvisionNfcHceDto,
  ) {
    return this.ticketsService.provisionNfcHce(tokenId, body);
  }

  // Antrean penulisan NFC otomatis (ketika HP lolos QR+NIK, laptop bridge menuliskan ke kartu NFC)
  @Get('nfc/pending-writes')
  getPendingNfcWrites(
    @Query('organizerUserId', ParseIntPipe) organizerUserId: number,
  ) {
    return this.ticketsService.getPendingNfcWrites(organizerUserId);
  }

  @Post('nfc/pending-writes/:tokenId/dismiss')
  dismissPendingNfcWrite(
    @Param('tokenId', ParseIntPipe) tokenId: number,
    @Body('organizerUserId', ParseIntPipe) organizerUserId: number,
  ) {
    return this.ticketsService.dismissPendingNfcWrite(organizerUserId, tokenId);
  }

  // Endpoint admin untuk melihat riwayat pembelian tiket (timestamp on-chain) dengan filter event/global
  // GET http://localhost:3001/api/tickets/admin/purchase-history?adminUserId=1&eventId=10
  @Get('admin/purchase-history')
  async getAdminPurchaseHistory(
    @Query('adminUserId', ParseIntPipe) adminUserId: number,
    @Query('eventId') eventIdRaw?: string,
  ) {
    const parsedEventId =
      eventIdRaw && /^\d+$/.test(eventIdRaw.trim())
        ? Number(eventIdRaw.trim())
        : undefined;
    return this.ticketsService.getAdminPurchaseHistory(
      adminUserId,
      parsedEventId,
    );
  }

  // Endpoint untuk mengecek status dan kepemilikan tiket on-chain (Gratis Gas)
  // GET http://localhost:3001/api/tickets/1
  @Get(':tokenId') // pakai get karena cuma mau baca data
  async getTicket(@Param('tokenId', ParseIntPipe) tokenId: number) {
    return this.ticketsService.getTicket(tokenId);
  }

  // Endpoint Request Snap Token Midtrans
  // POST http://localhost:3001/api/tickets/create-snap
  @Post('create-snap') // pakai post karena kita mau update data
  async createSnap(@Body() createSnapDto: CreateSnapDto) {
    return this.ticketsService.createSnapTransaction(createSnapDto);
  }

  // Endpoint Webhook Notifikasi Midtrans (dipanggil server Midtrans, diverifikasi via signature_key)
  // POST http://localhost:3001/api/tickets/midtrans-webhook
  @Public()
  @Post('midtrans-webhook')
  @HttpCode(HttpStatus.OK)
  async handleMidtransWebhook(@Body() notificationPayload: any) {
    return this.ticketsService.handleMidtransWebhook(notificationPayload);
  }

   // Endpoint untuk mengambil semua order milik pembeli
  // GET http://localhost:3001/api/tickets/my-orders/:walletAddress
  @Get('my-orders/:walletAddress')
  async getMyOrders(@Param('walletAddress') walletAddress: string) {
    return this.ticketsService.getMyOrders(walletAddress);
  }

}
