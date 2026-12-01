# TASKS — Peta Kerja Menuju Sidang

> Acuan: `dokumen/Proposal TA_160423176.pdf` dan `dokumen/TA_..._160423176.pdf` (Bab 1–3).
> Kotak cuma boleh dicentang kalau **buktinya udah ada**: kode jalan dan teruji, transaksi kecatat di Sepolia, atau naskah selesai.
>
> Terakhir disesuaikan dengan kode: **1 Desember 2026**.

## Ringkasan

| Tahap | Isi | Status |
|---|---|---|
| 1–2 | Persiapan dan analisis (Bab 1–3) | ✅ Selesai |
| 3 | Desain sistem (Bab 4) | 🚧 Diagram selesai, naskah lagi ditulis |
| 4A | `TicketContract` + test | ✅ Selesai |
| 4B | `MarketplaceContract` + test | ✅ Selesai |
| 4C | Deploy Sepolia | ✅ Aktif (alamat di `docs/kerja/alamat-kontrak.md`) |
| 4D | Backend NestJS | ✅ Alur utama jalan, sisa beberapa perbaikan |
| 4E | Frontend Next.js | ✅ Alur utama jalan, UI bahasa Indonesia |
| 5 | Uji coba dan SUS (Bab 6) | ❌ Belum |
| 6 | Laporan akhir (Bab 4–7) | 🚧 Bab 4 lagi jalan |

## Keputusan yang udah diambil

Ini hasil konsultasi dan diskusi selama pengerjaan, yang sekarang udah kebawa di kode:

- **Skema KYC:** cuma hash NIK (HMAC-SHA256 + pepper). NIK asli dan foto KTP ga disimpan.
- **Pengirim transaksi:** wallet admin (EOA) kirim semua transaksi. Ga pakai Paymaster / UserOperation.
- **Listing resale dicatat on-chain** lewat `listTicket` / `cancelListing`, bukan cuma di MySQL.
- **Batas tiket per dompet tetap dipakai**, nilainya diatur organizer per event.
- **Kursi:** nomor kursi otomatis berurutan per kategori, tanpa denah kursi interaktif (batasan Proposal #5).
- **Cek di gerbang dua langkah:** QR dinamis 60 detik + KTP fisik.
- **Urutan proses:** MySQL dulu dengan status pending, baru transaksi on-chain (arahan dosen, 20 November).
- **Pemulihan akun:** ga dikerjain, ga ada di Proposal/Laporan.

## Revisi Demo Final #1 (30 November 2026)

Sumber: rekaman demo dan evaluasinya di `explanation/evaluasi-demo-final-1.md`.

### Dari penguji

- [ ] **1.** Backend panggil `setSaleStartTime` setelah `createEvent` + `addCategory` (`events.service.ts`). Sekarang nilainya 0 di Sepolia, jadi jam buka flash sale cuma dijaga backend. Ini syarat jawaban soal pre-mint.
- [ ] **2.** Bab 6 pakai angka: test berulang (fuzz) untuk transfer langsung, `markUsed` dua kali, `QuotaExceeded`, `maxPerWallet` lewat resale. Laporkan jumlah percobaan dan jumlah yang berhasil (harus 0).
- [ ] **3.** Layar hasil scan buat petugas: tampilkan valid / tidak, event, kategori, kursi. `tokenId` dan alamat dompet disembunyikan di bagian detail.
- [ ] **4.** Halaman admin pemulihan akun menampilkan hasil cocok NIK (`nikMatched`). Cek dulu apakah udah tampil.
- [ ] **5.** Log aksi admin: tangguhkan organizer, ubah peran, tambah / nonaktifkan admin. Keputusan organizer dan pemulihan akun udah nyimpan `reviewed_by`.
- [ ] **6.** Pre-mint semua tiket waktu event dibuat: **jangan dikerjain dulu**. Bawa perbandingan ke dosbing (harga, kuota, dan jam buka udah on-chain sejak event dibuat; tiket ga bisa dicetak sebelum penjualan dibuka setelah nomor 1 selesai). Kerjain cuma kalau dosbing tetap minta.

### Celah yang ketemu waktu latihan sidang

- [ ] **7.** Refund ganda: mint sukses tapi simpan `ticket_cache` gagal tetap masuk `catch` dan di-refund (`processPaidOrder`). Refund cuma boleh kalau mint-nya yang gagal.
- [ ] **8.** Email OTP dikirim di dalam transaksi database waktu daftar (`register`). Pindah ke setelah commit. Ini penyebab halaman daftar macet waktu Mailtrap timeout di demo.
- [ ] **9.** OTP: maksimal 5 kali salah lalu OTP dihanguskan, reset hitungan di `resendOtp`, hapus OTP dari `console.log`.
- [ ] **10.** `setupWallet` hitung ulang alamat dompet dari `pubX` / `pubY`, jangan percaya `walletAddress` dari browser.
- [ ] **11.** Cadangan `ticket_cache` di `listTicketForResale` ambil order asal tiket itu, bukan order `PAID` terbaru milik siapa aja.
- [ ] **12.** Login tetap jalanin `bcrypt.compare` walau email ga ada, biar waktu respons ga bocorin email terdaftar.
- [ ] **13.** Komentar "Atomic Pessimistic State Update" di `verifyDualScanGate` diganti "conditional update".

### Ga diubah di kode

- Verifikasi NIK ke Dukcapil, pencocokan foto KTP oleh petugas, NFC / OCR KTP: saran pengembangan di Bab 7.
- Penjelasan allowlist (siapa yang menyetujui: owner lewat `setMarketplace`) dan alur tiap klik: ditulis di Bab 4.

## Tahap 3 — Desain (Bab 4)

- [x] Arsitektur 3 komponen (frontend, backend, kontrak).
- [x] Diagram alur daftar, beli, resale, dan cek di gerbang.
- [x] ERD MySQL final (`design/erd-nft-final.png`).
- [x] 23 diagram whiteboard buat Bab 4 (folder `design/whiteboard/`, ga ikut git).
- [x] Kerangka subbab desain keamanan data (`design/bab4-desain-keamanan-data.md`).
- [ ] Naskah Bab 4 lengkap (ERD, arsitektur, blockchain, smart contract, API, proses, keamanan data, UI).
- [ ] Diagram / mockup buat subbab UI.

## Tahap 4 — Implementasi

### Kontrak

- [x] `TicketContract`: event, kategori, `mintTicket` dengan izin EIP-712, kunci `originalPrice`, `maxPerWallet`, `registerIdentity`, `markUsed`, transfer cuma lewat marketplace, flash sale on-chain.
- [x] `MarketplaceContract`: `listTicket`, `cancelListing`, `executeResale` dengan harga = `originalPrice`.
- [x] 44 test Foundry lulus.
- [ ] Tambah test `markUsed` (dipakai dua kali, yang manggil ga berhak) dan `QuotaExceeded`.
- [ ] Hapus `contracts/flattened.sol` kalau udah ga dipakai buat verifikasi Etherscan.

### Backend

- [x] Daftar + OTP email, login, sesi, role CUSTOMER / ORGANIZER.
- [x] Hash NIK HMAC-SHA256 (`common/nik-hash.ts`).
- [x] Aktivasi dompet + `registerIdentity` dengan status `PENDING/ACTIVE/FAILED`.
- [x] Bikin event: validasi → Pinata → MySQL `PENDING` → on-chain → `ACTIVE/FAILED`, plus endpoint `retry-chain`.
- [x] Beli tiket: Turnstile, flash sale, `maxPerWallet`, Snap 10 menit, webhook SHA-512, mint, refund kalau gagal.
- [x] Resale: list, batal, beli, refund kalau listing udah ga valid.
- [x] Cek di gerbang: cek organizer pemilik event, tanda tangan passkey, hash NIK ke blockchain, `markUsed`.
- [x] Struk transaksi dicek beneran sukses (`waitForSuccess`).
- [x] `InternalApiGuard` di semua controller, kecuali webhook Midtrans.
- [x] Dana hasil resale buat penjual dicatat (`seller_fee`, `seller_proceeds`) + popup "tiket terjual". Cuma pencatatan, ga ada pencairan nyata (sandbox).
- [x] Verifikasi organizer: entity `Organizer` / `OrganizerDocument` / `Admin`, ajukan diri + upload dokumen (folder privat, cek magic bytes), antrean admin, setujui / tolak / tangguhkan, dokumen dihapus setelah keputusan. Role `ADMIN`; cuma organizer `ACTIVE` yang boleh bikin event.
- [x] Email via Mailtrap: keputusan organizer (disetujui / ditolak + alasan) dan nota pembelian tiket reguler + resale.
- [ ] Backend jangan percaya `organizersId` dari request waktu bikin event, ambil dari sesi.
- [ ] Organizer ditangguhkan: tutup penjualan event yang lagi jalan (`setSalesOpen(false)`), opsional.
- [ ] `getOrderStatus` cek order itu milik yang lagi login.
- [ ] Order reguler yang dibayar telat (setelah reservasi lepas) di-refund otomatis, kayak resale.
- [ ] Map `failedResaleOrders` di memori dibatasi atau dipindah ke database.
- [ ] Panggil `setSaleStartTime` biar jam flash sale juga dijaga on-chain. **Bukan opsional lagi**, lihat Revisi Demo Final #1 nomor 1.

### Frontend

- [x] Daftar, OTP, login, aktivasi dompet passkey.
- [x] Beranda dengan banner, katalog, beli tiket, flash sale.
- [x] Tiket saya + QR dinamis 60 detik, riwayat pesanan.
- [x] Resale: daftar, detail, beli.
- [x] Dashboard organizer, bikin event, scanner gerbang (kamera + manual).
- [x] UI full bahasa Indonesia, alert browser diganti pesan di halaman.
- [x] Form "Jadi organizer" + panel admin `/admin` (sidebar kiri) buat verifikasi organizer.
- [ ] Tombol "coba lagi" dan badge status untuk event yang `FAILED` on-chain.
- [ ] Gambar QR dibuat di browser sendiri, jangan lewat `api.qrserver.com`.

## Tahap 5 — Uji coba (Bab 6)

- [ ] Uji fungsional 3 alur utama + cek di gerbang, didokumentasiin per skenario.
- [ ] Uji keamanan di Sepolia dengan hash transaksi: transfer langsung ditolak, harga resale ga bisa diubah, mint tanpa izin ditolak, `maxPerWallet`, tiket dipakai ulang, NIK orang lain.
- [ ] Laporan gas per fungsi (`forge test --gas-report`).
- [ ] Waktu dari lunas sampai tiket tercetak (beberapa sampel).
- [ ] Uji pengguna + kuesioner SUS.

## Tahap 6 — Laporan

- [ ] Bab 4 Desain Sistem.
- [ ] Bab 5 Implementasi.
- [ ] Bab 6 Uji Coba dan Evaluasi.
- [ ] Bab 7 Kesimpulan dan Saran.
- [ ] Cek plagiarisme dan ACC pembimbing.
