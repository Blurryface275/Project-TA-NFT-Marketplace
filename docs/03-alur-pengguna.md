# 03 — Alur Pengguna

Ada empat alur: daftar, beli tiket, jual lagi (resale), dan cek tiket di gerbang. Tiga yang pertama itu alur utama di Proposal (Gambar 1), yang keempat alur pendukung.

Semua alur yang nyentuh blockchain ngikutin aturan **MySQL dulu, baru blockchain** (lihat `01-cara-kerja-sistem.md`).

## 1. Daftar akun dan aktivasi dompet

Prosesnya dua tahap. Tahap pertama kayak daftar di situs biasa. Tahap kedua baru urusan dompet.

**Tahap 1 — bikin akun** (`/signup`)

1. Pengguna isi nama, email, password, dan NIK 16 digit.
2. Backend ngitung hash NIK pakai HMAC-SHA256 dengan *pepper* rahasia server. NIK aslinya langsung dibuang.
3. Kalau hash itu udah dipakai akun lain, pendaftaran ditolak. Jadi satu KTP cuma bisa satu akun.
4. Password di-hash pakai bcrypt, akun disimpan, dan kode OTP dikirim ke email.
5. Pengguna masukin OTP. Email terverifikasi, bisa login.

**Tahap 2 — aktivasi dompet** (muncul waktu mau beli tiket pertama kali)

1. Browser minta bikin passkey (sidik jari, Face ID, atau PIN perangkat).
2. ZeroDev SDK ngitung alamat smart account dari public key passkey itu. Alamatnya pasti (pakai CREATE2), walaupun dompetnya belum pernah di-deploy.
3. Backend nyimpen passkey (`credential_id`, public key X dan Y) dan alamat dompet, dengan `identity_status = PENDING`.
4. Wallet admin manggil `registerIdentity(alamat, hashNIK)` di kontrak.
5. Kalau sukses, status jadi `ACTIVE`. Kalau gagal, passkey dan alamat dompet dihapus lagi, pengguna tinggal coba aktivasi ulang.

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant FE as Frontend
    participant BE as Backend
    participant TC as TicketContract
    U->>FE: isi nama, email, password, NIK
    FE->>BE: POST /api/auth/register
    BE->>BE: hash NIK (HMAC), cek duplikat, simpan akun
    BE-->>U: kirim OTP ke email
    U->>FE: masukin OTP
    FE->>BE: POST /api/auth/verify-otp
    Note over U,FE: nanti, waktu mau beli pertama kali
    U->>FE: bikin passkey
    FE->>FE: ZeroDev hitung alamat dompet
    FE->>BE: POST /api/auth/setup-wallet
    BE->>BE: simpan passkey + alamat (PENDING)
    BE->>TC: registerIdentity(alamat, hashNIK)
    BE->>BE: status ACTIVE (atau hapus lagi kalau gagal)
```

Login cukup pakai email + password. Passkey dipakai lagi nanti waktu bikin QR tiket.

## 2. Beli tiket reguler

1. Pengguna pilih event dan kategori di `/dashboard/buy` (atau `/dashboard/flash-sale` kalau eventnya flash sale).
2. Selesaiin tantangan Cloudflare Turnstile.
3. Backend ngecek banyak hal sebelum bikin tagihan:
   - token Turnstile valid (dicek ke server Cloudflare),
   - event udah `ACTIVE` on-chain,
   - flash sale udah dibuka (`saleStartTime`),
   - dompet udah aktif dan belum melewati `maxPerWallet`,
   - kuota kategori masih ada.
4. Backend bikin order `pending` di MySQL, terus minta tagihan Snap ke Midtrans. Totalnya harga tiket + biaya admin (Rp5.000 + 2,5%). Tagihan berlaku 10 menit.
5. Pengguna bayar di popup Midtrans (QRIS, Virtual Account, dll).
6. Midtrans ngirim webhook ke backend. Backend cek tanda tangan SHA-512-nya.
7. Order diubah jadi `minting`, lalu backend bikin tanda tangan EIP-712 dan wallet admin manggil `mintTicket`.
8. Kontrak ngecek tanda tangan, nonce, kuota, dan `maxPerWallet`, lalu nyetak NFT ke dompet pembeli dengan `originalPrice` terkunci.
9. Kalau sukses: order `paid`, tiket masuk `ticket_cache` lengkap dengan nomor kursi.
10. Kalau cetak gagal: dana di-refund lewat Midtrans dan order jadi `refunded`.
11. Kalau ga dibayar sampai lewat waktu: order `cancelled` / `failed` dan kuotanya balik lagi.

```mermaid
sequenceDiagram
    actor U as Pembeli
    participant FE as Frontend
    participant BE as Backend
    participant MT as Midtrans
    participant TC as TicketContract
    U->>FE: pilih kategori + lolos Turnstile
    FE->>BE: POST /api/tickets/create-snap
    BE->>BE: cek Turnstile, flash sale, maxPerWallet, kuota
    BE->>BE: order pending
    BE->>MT: minta tagihan Snap (10 menit)
    U->>MT: bayar
    MT->>BE: webhook lunas
    BE->>BE: order minting + tanda tangan EIP-712
    BE->>TC: mintTicket(to, event, kategori, nonce, ttd)
    alt sukses
        BE->>BE: order paid + simpan ticket_cache
    else gagal
        BE->>MT: refund
        BE->>BE: order refunded
    end
```

## 3. Jual lagi (resale)

**Pasang tiket**

1. Penjual buka "Tiket Saya", pilih tiket yang belum dipakai, klik jual.
2. Harga ga bisa diisi. Otomatis sama dengan `originalPrice`.
3. Backend bikin listing `PENDING`, wallet admin manggil `listTicket` di marketplace, lalu listing jadi `ACTIVE`.
4. Marketplace nolak kalau tiket udah dipakai, eventnya udah lewat, atau yang ngaku penjual bukan pemilik tiket.

**Batal jual:** listing jadi `CANCELLING`, wallet admin manggil `cancelListing`, lalu `CANCELLED`. Tiket tetap di dompet penjual.

**Beli tiket resale**

1. Pembeli buka `/dashboard/resale`, pilih tiket.
2. Backend ngecek dompet pembeli (aktif, belum lewat `maxPerWallet`, bukan penjualnya sendiri).
3. Listing dikunci `LOCKED` buat pembeli itu, terus dibuatin tagihan Midtrans: harga awal + biaya admin pembeli (Rp5.000 + 2,5%).
4. Setelah webhook lunas, listing jadi `TRANSFERRING`, wallet admin manggil `executeResale`, dan marketplace mindahin NFT dari penjual ke pembeli.
5. Listing jadi `SOLD`. Penjual juga kena biaya admin yang sama, jadi dana bersih penjual = harga awal − biaya admin. Angka ini dicatat di database dan ditampilin ke penjual lewat popup.
6. Kalau pembayaran masuk tapi listingnya udah ga valid, uangnya di-refund otomatis.

Karena ini sandbox, dana penjual cuma **dicatat**, ga ada uang yang beneran dicairkan.

## 4. Cek tiket di gerbang

Yang jaga gerbang itu organizer, login di `/dashboard/verify`. Pengecekannya dua langkah, makanya disebut *dual scan*.

1. **Scan 1 — QR di HP pengunjung.** QR di "Tiket Saya" berganti tiap 60 detik dan berisi `tokenId`, alamat dompet, nonce acak, waktu, dan tanda tangan passkey. Jadi screenshot QR ga berguna setelah semenit.
2. **Scan 2 — KTP fisik.** Organizer scan atau ketik NIK dari KTP pengunjung.
3. Backend ngecek:
   - QR belum lewat 60 detik dan tanda tangan passkey-nya valid,
   - tiketnya milik event organizer yang lagi login,
   - tiket belum dipakai (di DB dan on-chain),
   - HMAC(NIK hasil scan) sama dengan `userIdentities[ownerOf(tokenId)]` di kontrak.
4. Kalau semua cocok: tiket ditandai terpakai di MySQL dulu, lalu wallet admin manggil `markUsed(tokenId)`. Layar organizer jadi hijau.
5. Kalau ada yang ga cocok: ditolak, layar merah. Tiket yang udah dipakai otomatis ditolak kalau di-scan lagi.

Kalau kamera ga bisa dipakai, ada **mode manual**: organizer ngetik nomor tiket dan NIK. Di mode ini cek QR dan tanda tangan passkey dilewati, tapi cek NIK ke blockchain tetap jalan.

Cara ini juga nangkep joki. Kalau joki nuker tiket pakai KTP-nya sendiri, hash NIK-nya beda sama pemilik tiket yang tercatat di blockchain.
