# 01 — Cara Kerja Sistem

## Tiga bagian utama

Bayangin sistem ini kayak toko tiket:

- **Frontend (Next.js)** itu etalasenya. Tempat orang lihat event, daftar, bayar, dan buka tiketnya.
- **Backend (NestJS)** itu kasir sekaligus gudang. Dia yang ngecek pembayaran, nyimpen data akun, dan nyuruh blockchain nyetak tiket.
- **Smart contract (Sepolia)** itu notaris. Dia yang nyatet siapa pemilik tiket, dan aturannya ga bisa diubah siapa pun, termasuk sama kasirnya.

Kenapa aturan penting (kuota, harga awal, jalur pindah tangan) ditaruh di smart contract, bukan di backend? Karena kalau server kita dibobol, aturan itu tetap jalan. Penyerang bisa ngacak-ngacak database, tapi ga bisa nyuruh kontrak naikin harga resale.

```mermaid
graph LR
    User["Pengguna (browser / HP)"] --> FE["Frontend Next.js"]
    FE -->|"cek manusia"| TS["Cloudflare Turnstile"]
    FE -->|"hitung alamat dompet dari passkey"| ZD["ZeroDev SDK"]
    FE -->|"REST + x-internal-key"| BE["Backend NestJS"]
    FE -->|"popup bayar"| MT["Midtrans Snap"]
    MT -->|"webhook lunas"| BE
    BE --> DB[("MySQL")]
    BE -->|"upload gambar + metadata"| PN["Pinata IPFS"]
    BE -->|"wallet admin kirim transaksi (Alchemy RPC)"| TC["TicketContract"]
    BE --> MC["MarketplaceContract"]
    MC -->|"satu-satunya jalur transfer"| TC
```

## Siapa ngerjain apa

| Bagian | Tugasnya | Yang ga boleh dia lakuin |
|---|---|---|
| Frontend | Nampilin halaman, minta passkey, munculin widget Turnstile dan popup Midtrans, bikin QR tiket | Nyimpen kunci rahasia. Semua cek penting diulang di backend |
| Backend | Akun dan OTP, hash NIK, cek Turnstile, terima webhook Midtrans, tanda tangan izin cetak (EIP-712), kirim semua transaksi on-chain pakai wallet admin, upload ke Pinata | Ngubah kuota atau harga awal yang udah tercatat di kontrak |
| Smart contract | Nyetak NFT, jaga kuota dan `maxPerWallet`, kunci `originalPrice`, tolak transfer di luar marketplace, tandai tiket terpakai | Nyimpen data pribadi. Yang ada cuma hash NIK |

Pintu backend dijaga `InternalApiGuard`. Semua endpoint cuma bisa dipanggil server Next.js yang bawa header `x-internal-key`. Pengecualiannya cuma webhook Midtrans, yang dicek pakai tanda tangan SHA-512 dari Midtrans.

## Siapa yang bayar gas?

Semua transaksi on-chain (bikin event, cetak tiket, daftar identitas, resale, tandai terpakai) dikirim backend pakai **wallet admin** (`ADMIN_PRIVATE_KEY`). Pengguna ga pernah ngirim transaksi sendiri dan ga butuh ETH.

Gasnya dibiayai dari biaya admin yang ikut dibayar pembeli: **Rp5.000 + 2,5% dari harga tiket**.

Dompet pengguna (smart account dari passkey) cuma jadi **alamat pemilik tiket**. Kontrak dompetnya sendiri ga pernah di-deploy, karena memang ga perlu ngirim transaksi.

## Data disimpan di mana

| Tempat | Isinya | Sifatnya |
|---|---|---|
| Blockchain (Sepolia) | Pemilik tiket, harga awal, status terpakai, kuota, jumlah beli per dompet, hash NIK, status listing resale | Permanen, publik, jadi sumber kebenaran |
| MySQL | Akun, password (bcrypt), passkey, hash NIK, event, order, listing resale, cache tiket | Privat, cepat dibaca |
| IPFS (Pinata) | Gambar tiket dan metadata JSON (nama event, venue, tanggal, kategori) | Alamatnya sidik jari isi file, jadi ketahuan kalau diganti |

Kalau MySQL dan blockchain beda pendapat, yang dipercaya blockchain. MySQL cuma salinan biar halaman cepat kebuka.

## Aturan urutan: MySQL dulu, baru blockchain

Ini aturan dari dosen pembimbing. Setiap proses yang nyentuh blockchain jalannya begini:

1. Tulis dulu ke MySQL dengan status "pending" (misalnya order `minting`, event `PENDING`, listing `PENDING`).
2. Kirim transaksi ke Sepolia.
3. Tunggu struk transaksinya (`receipt.status`).
4. Kalau sukses, status diubah jadi final. Kalau gagal, ditandai `FAILED` atau dikembalikan (misalnya refund).

Jadi ga ada transaksi on-chain yang "hilang jejak" di database.

## Lima aturan yang dipegang kontrak

1. **Satu kontrak buat semua event.** Event dibedain pakai `eventId`. Lebih hemat dan lebih gampang diaudit daripada satu kontrak per event.
2. **Transfer cuma lewat marketplace.** `_update` nolak perpindahan NFT yang ga dipanggil `MarketplaceContract`.
3. **Harga resale = harga awal.** `originalPrice` dikunci waktu tiket dicetak dan marketplace selalu baca dari situ.
4. **Cetak tiket harus ada izin dari backend.** `mintTicket` cuma jalan kalau ada tanda tangan EIP-712 dari `systemSigner`, dan tiap tanda tangan cuma bisa dipakai sekali (nonce).
5. **Batas per dompet.** Satu dompet maksimal `maxPerWallet` tiket per event, termasuk tiket hasil beli resale.
