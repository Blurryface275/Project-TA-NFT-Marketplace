# 07 — Pembayaran, Penyimpanan Gambar, dan Penyaring Bot

Ada empat layanan luar yang dipakai, masing-masing satu tugas.

## Midtrans — kasir pakai uang mainan

Kita pakai **Midtrans sandbox**. Pembayarannya pura-pura, tapi alurnya sama persis kayak yang asli. Ga ada uang beneran yang pindah.

Alurnya, kalau diibaratin warung:

1. Server bikin "nota tagihan" (Snap) dan kasih ke kamu. Nota ini berlaku **10 menit**.
2. Kamu bayar di kasir Midtrans (QRIS, Virtual Account, dll).
3. Kasir ngirim **tanda terima resmi** langsung ke server (namanya *webhook*), bukan lewat kamu.
4. Server **cuma percaya tanda terima ini**, dan tanda tangannya dicek pakai SHA-512. Kalau browser ngaku "udah bayar kok", server ga peduli. Tanpa aturan ini, siapa aja bisa ngaku udah bayar.
5. Kasir kadang ngirim tanda terima **dua kali**. Server ngenalin nota yang sama dan ga nyetak tiket dua kali.

Hal lain yang udah ditangani:

- **Ga ada webhook (di localhost):** server nanya langsung status nota ke Midtrans waktu halaman ngecek status order.
- **Popup ditutup:** kalau dibuka lagi, pakai nota yang sama, bukan bikin order baru.
- **Bayar tapi tiket gagal dicetak:** server minta refund ke Midtrans, order jadi `refunded`.
- **Bayar resale tapi listing udah ga valid:** uangnya juga di-refund otomatis.
- **Kuota ditahan 12 menit**, 2 menit lebih lama dari nota, biar kasir selalu tutup duluan sebelum kuota dilepas ke orang lain.

Biaya admin: **Rp5.000 + 2,5% dari harga tiket**. Di resale, pembeli dan penjual sama-sama kena biaya ini. Biaya admin inilah yang ngebiayain gas wallet admin.

Buat development: ada `POST /api/tickets/simulate-pay/:orderId` buat pura-pura bayar tanpa buka Midtrans. Endpoint ini ditolak kalau `NODE_ENV=production`.

**Buat developer:** `midtrans-client` 1.4.x, mode sandbox. Semua panggilan ke API Midtrans lewat satu helper `midtransRequest` di `tickets.service.ts`.

## Pinata / IPFS — gudang gambar yang alamatnya sidik jari

Gambar tiket dan keterangan event (nama, tanggal, venue, kategori) ga disimpan di blockchain, kemahalan. Disimpan di **IPFS** lewat layanan **Pinata**, yang jagain file-nya biar ga hilang.

Kenapa IPFS, bukan folder biasa di server? Karena **alamat file di IPFS (CID) itu sidik jari isinya**. Kalau ada yang ganti gambar tiket diam-diam, alamatnya ikut berubah dan ga cocok lagi sama yang dicatat di blockchain. Ketahuan.

Urutannya waktu organizer bikin event:

1. Input dicek dulu (biar ga upload sia-sia kalau datanya salah).
2. Gambar diupload ke Pinata, dapet CID.
3. Metadata JSON (nama, venue, tanggal, kategori, link gambar) diupload, dapet CID lagi.
4. Event disimpan di MySQL (`PENDING`) bareng link metadata (`ipfs://...`), lalu link itu dikirim ke kontrak lewat `createEvent`.

Kalau nyimpen ke MySQL gagal, file di Pinata dihapus lagi biar ga numpuk. Kalau yang gagal langkah on-chain, event jadi `FAILED` dan bisa dicoba lagi pakai file yang sama.

**Buat developer:** paket `pinata` 2.5.x (bukan `@pinata/sdk` yang lama). Butuh `PINATA_JWT` dan `PINATA_GATEWAY`.

## Cloudflare Turnstile — satpam di pintu situs

Satpam yang nilai "ini manusia atau robot?" tanpa nyuruh kamu milih gambar lampu merah. Kalau lolos, kamu dapet "karcis" (token) yang ikut dikirim waktu klik beli.

Aturannya:

- Karcis **dicek di server** lewat `/siteverify`, bukan di browser.
- Frontend sekarang wajib dapet token asli dari widget. Dulu sempat ada token cadangan palsu, udah dibuang.
- Kalau `TURNSTILE_SECRET_KEY` di backend kosong, cek ini dilewati. Itu cuma buat development, di demo harus diisi.

Satpam ini **ga gantiin tanda tangan EIP-712 di kontrak**. Robot pinter bisa lewat "pintu belakang", manggil kontrak langsung tanpa buka situs. Yang jaga pintu belakang itu tanda tangan `systemSigner` (lihat `05-smart-contract.md`). Dua penjaga buat dua pintu.

Satpam ini juga **ga bisa ngehentiin manusia** yang kerja manual pakai banyak HP. Itu keterbatasan yang kita akui (`10-keterbatasan.md`).

## Alchemy — jalur telepon ke blockchain

Backend ga bisa langsung "nyambung" ke blockchain, butuh penyedia jalur (RPC). Kita pakai **Alchemy** untuk Sepolia (`SEPOLIA_RPC_URL`). Semua transaksi wallet admin dan semua pembacaan data on-chain lewat jalur ini, pakai viem.
