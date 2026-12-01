import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST || 'sandbox.smtp.mailtrap.io',
      port: Number(process.env.MAIL_PORT) || 2525,
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
      // Default nodemailer 120 detik bikin request daftar macet kalau port SMTP diblokir jaringan
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async sendOtpEmail(to: string, name: string, otp: string): Promise<boolean> {
    try {
      const mailOptions = {
        from:
          process.env.MAIL_FROM ||
          '"Web3 NFT Marketplace" <noreply@nftmarketplace.local>',
        to,
        subject: `${otp} is your verification code`,
        html: `
          <div style="background-color: #f3f4f6; padding: 40px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
            <div style="max-width: 480px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);">
              
              <!-- Header Banner -->
              <div style="background-color: #4f46e5; padding: 22px 20px; text-align: center;">
                <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: 0.3px;">
                  Your OTP Code
                </h1>
              </div>

              <!-- Body Content -->
              <div style="padding: 32px 28px; color: #374151; font-size: 14px; line-height: 1.6;">
                <p style="margin-top: 0; margin-bottom: 16px; font-weight: 600; color: #111827;">
                  Hello ${name},
                </p>
                <p style="margin-bottom: 24px; color: #4b5563;">
                  Your One-Time Password (OTP) for account verification is:
                </p>

                <!-- OTP Box -->
                <div style="background-color: #f1f5f9; border-radius: 8px; padding: 14px 20px; text-align: center; margin: 24px 0;">
                  <span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #4338ca; font-family: 'Courier New', Courier, monospace;">
                    ${otp}
                  </span>
                </div>

                <p style="margin-top: 24px; margin-bottom: 8px; color: #4b5563;">
                  This OTP is valid for <strong>10 minutes</strong>. Please do not share this code with anyone.
                </p>
                <p style="margin-top: 0; margin-bottom: 16px; color: #6b7280; font-size: 13px;">
                  If you didn't request this code, please ignore this email.
                </p>
                <p style="margin: 0; color: #374151; font-weight: 500;">
                  Thank you for using our service!
                </p>
              </div>

              <!-- Footer -->
              <div style="background-color: #f9fafb; padding: 16px; text-align: center; border-top: 1px solid #f3f4f6; font-size: 12px; color: #9ca3af;">
                &copy; ${new Date().getFullYear()} Web3 NFT Marketplace. All rights reserved.
              </div>

            </div>
          </div>
        `,
      };
      await this.transporter.sendMail(mailOptions);
      this.logger.log(`📧 [Mailtrap] Berhasil mengirimkan email OTP ke ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `❌ [Mailtrap] Gagal mengirimkan email ke ${to}:`,
        error,
      );
      return false;
    }
  }

  async sendTransactionFailedEmail(
    to: string,
    name: string,
    orderId: string,
    amount: number,
    refunded: boolean,
  ): Promise<void> {
    try {
      const formattedAmount = `Rp ${Number(amount).toLocaleString('id-ID')}`;
      const refundStatusText = refunded
        ? 'Dana Anda telah dikembalikan secara otomatis melalui Midtrans. Proses pencairan ke metode pembayaran Anda mengikuti ketentuan masing-masing penyedia pembayaran.'
        : 'Pengembalian dana Anda sedang diproses secara manual oleh tim kami. Tim support akan segera menghubungi Anda atau memproses refund ke rekening/metode pembayaran Anda.';

      const mailOptions = {
        from:
          process.env.MAIL_FROM ||
          '"Web3 NFT Marketplace" <noreply@nftmarketplace.local>',
        to,
        subject: `Transaksi Gagal - Pengembalian Dana Order #${orderId}`,
        html: `
          <div style="background-color: #f3f4f6; padding: 40px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
            <div style="max-width: 480px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);">
              <div style="background-color: #dc2626; padding: 22px 20px; text-align: center;">
                <h1 style="color: #ffffff; font-size: 20px; font-weight: 700; margin: 0;">
                  Transaksi Gagal
                </h1>
              </div>

              <div style="padding: 32px 28px; color: #374151; font-size: 14px; line-height: 1.6;">
                <p style="margin-top: 0; margin-bottom: 16px; font-weight: 600; color: #111827;">
                  Halo ${name},
                </p>
                <p style="margin-bottom: 16px; color: #4b5563;">
                  Mohon maaf, proses pencetakan/transfer tiket NFT untuk pesanan <strong>#${orderId}</strong> gagal diproses pada jaringan blockchain setelah pembayaran diterima.
                </p>

                <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin: 20px 0;">
                  <p style="margin: 0 0 6px 0; color: #991b1b; font-weight: 600;">
                    Detail Pengembalian Dana
                  </p>
                  <p style="margin: 0; color: #7f1d1d;">
                    Order ID: <strong>#${orderId}</strong><br/>
                    Nominal: <strong>${formattedAmount}</strong><br/>
                    Status: <strong>${refunded ? 'Dana Dikembalikan Otomatis' : 'Dalam Proses Refund Manual'}</strong>
                  </p>
                </div>

                <p style="margin-bottom: 16px; color: #4b5563;">
                  ${refundStatusText}
                </p>
                <p style="margin: 0; color: #374151; font-weight: 500;">
                  Terima kasih atas pengertian Anda.
                </p>
              </div>

              <div style="background-color: #f9fafb; padding: 16px; text-align: center; border-top: 1px solid #f3f4f6; font-size: 12px; color: #9ca3af;">
                &copy; ${new Date().getFullYear()} Web3 NFT Marketplace. All rights reserved.
              </div>
            </div>
          </div>
        `,
      };

      await this.transporter.sendMail(mailOptions);
      this.logger.log(
        `📧 [Mailtrap] Berhasil mengirimkan email transaksi gagal untuk order #${orderId} ke ${to}`,
      );
    } catch (error) {
      this.logger.error(
        `❌ [Mailtrap] Gagal mengirimkan email transaksi gagal untuk order #${orderId} ke ${to}:`,
        error,
      );
    }
  }

  // Kabar hasil verifikasi organizer. Gagal kirim hanya dicatat, keputusan admin tetap berlaku.
  async sendOrganizerDecisionEmail(
    to: string,
    name: string,
    organizationName: string,
    approved: boolean,
    reason?: string,
  ): Promise<void> {
    const org = `<strong>${esc(organizationName)}</strong>`;
    const body = approved
      ? `<p>Pengajuan ${org} sebagai organizer sudah <strong style="color:#059669;">disetujui</strong>.</p>
         <p>Keluar lalu masuk lagi ke akunmu untuk membuka menu organizer dan mulai membuat event.</p>`
      : `<p>Pengajuan ${org} sebagai organizer <strong style="color:#e11d48;">ditolak</strong>.</p>
         <div style="background:#fff1f2;border-radius:8px;padding:12px 16px;margin:16px 0;color:#9f1239;">
           <strong>Alasan:</strong> ${esc(reason ?? '-')}
         </div>
         <p>Perbaiki data sesuai alasan di atas, lalu ajukan ulang dari menu "Jadi organizer".</p>`;
    await this.sendBranded(
      to,
      approved
        ? 'Pengajuan organizer disetujui'
        : 'Pengajuan organizer ditolak',
      approved ? 'Pengajuan Disetujui' : 'Pengajuan Ditolak',
      name,
      body,
      'keputusan organizer',
    );
  }

  // Nota pembelian tiket (reguler maupun resale) setelah NFT sudah sampai di dompet pembeli
  async sendPurchaseReceiptEmail(
    to: string,
    name: string,
    r: PurchaseReceipt,
  ): Promise<void> {
    const row = (label: string, value: string) =>
      `<tr><td style="padding:6px 0;color:#6b7280;">${label}</td><td style="padding:6px 0;text-align:right;color:#111827;">${value}</td></tr>`;
    const txLink = r.txHash
      ? `<a href="https://sepolia.etherscan.io/tx/${esc(r.txHash)}" style="color:#FF5A36;">Lihat di Etherscan</a>`
      : '-';
    const body = `
      <p>Terima kasih, pembayaranmu berhasil dan tiket NFT sudah masuk ke dompetmu. Berikut nota ${esc(r.kind.toLowerCase())}:</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0;">
        ${row('No. pesanan', esc(r.orderId))}
        ${row('Event', `<strong>${esc(r.eventName)}</strong>`)}
        ${row('Kategori', esc(r.categoryName))}
        ${row('Tanggal', esc(formatDate(r.startDate)))}
        ${row('Lokasi', esc(r.venue))}
        ${row('ID tiket', r.tokenId != null ? `#${r.tokenId}` : '-')}
        <tr><td colspan="2" style="border-top:1px solid #e5e7eb;padding-top:6px;"></td></tr>
        ${row('Harga tiket', rupiah(r.ticketPrice))}
        ${row('Biaya admin', rupiah(r.adminFee))}
        ${row('<strong>Total dibayar</strong>', `<strong>${rupiah(r.ticketPrice + r.adminFee)}</strong>`)}
        ${row('Transaksi on-chain', txLink)}
      </table>
      <p style="color:#6b7280;font-size:13px;">Tunjukkan QR tiket dari menu "Tiket saya" dan KTP asli saat masuk venue.</p>`;
    await this.sendBranded(
      to,
      `Nota ${r.kind} — ${r.eventName}`,
      'Pembayaran Berhasil',
      name,
      body,
      `nota order #${r.orderId}`,
    );
  }

  private async sendBranded(
    to: string,
    subject: string,
    heading: string,
    name: string,
    body: string,
    label: string,
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        from:
          process.env.MAIL_FROM ||
          '"Web3 NFT Marketplace" <noreply@nftmarketplace.local>',
        to,
        subject,
        html: `
          <div style="background-color:#f3f4f6;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
            <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;">
              <div style="background-color:#FF5A36;padding:22px 20px;text-align:center;">
                <h1 style="color:#ffffff;font-size:22px;font-weight:700;margin:0;">${esc(heading)}</h1>
              </div>
              <div style="padding:28px;color:#374151;font-size:14px;line-height:1.6;">
                <p style="margin-top:0;font-weight:600;color:#111827;">Halo ${esc(name)},</p>
                ${body}
              </div>
              <div style="background-color:#f9fafb;padding:16px;text-align:center;border-top:1px solid #f3f4f6;font-size:12px;color:#9ca3af;">
                &copy; ${new Date().getFullYear()} nftix
              </div>
            </div>
          </div>`,
      });
      this.logger.log(`📧 [Mailtrap] Email ${label} terkirim ke ${to}`);
    } catch (error) {
      this.logger.error(
        `❌ [Mailtrap] Gagal mengirim email ${label} ke ${to}:`,
        error,
      );
    }
  }
}

export type PurchaseReceipt = {
  kind: 'Pembelian Tiket' | 'Pembelian Resale';
  orderId: string;
  eventName: string;
  categoryName: string;
  venue: string;
  startDate: Date;
  ticketPrice: number;
  adminFee: number;
  tokenId: number | null;
  txHash: string | null;
};

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const formatDate = (d: Date) =>
  new Date(d).toLocaleString('id-ID', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
