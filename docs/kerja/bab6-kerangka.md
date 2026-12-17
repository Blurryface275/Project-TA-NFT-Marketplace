# Kerangka Bab 6 — Uji Coba dan Evaluasi

> Hasil council + grill-me (17 Des 2026). Tanpa SUS, tanpa wawancara. Semua subbab harus nembak dua klaim Tujuan Bab 1:
> **(K1)** aman dari pemalsuan tiket, **(K2)** aman dari manipulasi harga di pasar sekunder.
> Format tiap skenario: **Penyerang → Langkah → Hasil diharapkan → Hasil aktual → Bukti**.
> Bukti berlapis: log Foundry, tx revert Sepolia (hash Etherscan), screenshot UI/backend.

Pembuka bab (1 paragraf): jelasin bab ini cuma satu tahap, **verifikasi**, dan tujuannya nunjukin sistem *menolak* serangan, bukan cuma fitur jalan.

---

## 6.1 Lingkungan Uji dan Model Ancaman
- 6.1.1 Lingkungan: Sepolia, alamat `TicketContract` + `MarketplaceContract` (lihat `alamat-kontrak.md`), versi Foundry 1.7.1, OZ v5.7.0, akun uji (A = pembeli jujur, B = penyerang, relayer).
- 6.1.2 Model ancaman: tabel **aset – penyerang – klaim (K1/K2) – kontrol yang diuji**.
- 6.1.3 Kotak istilah singkat (nonce, replay, revert, allowlist, EIP-712) buat penguji awam.

## 6.2 Pengujian Pemalsuan Tiket (K1)
Tiap baris = 1 skenario, tabel rekap di akhir.
- 6.2.1 Mint tanpa izin cetak
- 6.2.2 Izin ditandatangani kunci selain `systemSigner`
- 6.2.3 Replay nonce yang sama
- 6.2.4 Parameter diubah setelah ditandatangani (harga / eventId)
- 6.2.5 QR kedaluwarsa (>60 dtk) dan tanda tangan passkey bukan pemilik
- 6.2.6 NIK tidak cocok di gerbang
- 6.2.7 Scan ulang setelah `markUsed` (+ `markUsed` oleh non-admin, `markUsed` dua kali) ← **celah tes baru**
- 6.2.8 NIK sama untuk dua akun ditolak
- Kontrol positif: kasus sah tiap skenario tetap berhasil (biar penolakan bukan karena salah setup).

## 6.3 Pengujian Manipulasi Harga dan Transfer Luar Platform (K2)
- 6.3.1 `transferFrom` / `safeTransferFrom` P2P → `TransferNotAllowed`
- 6.3.2 `approve` ke EOA lalu transfer
- 6.3.3 `listTicket` dengan harga ≠ `originalPrice` ← **celah tes baru kalau belum ada**
- 6.3.4 `listTicket` / `executeResale` oleh non-relayer
- 6.3.5 Beli listing yang sudah dibatalkan / sudah terjual
- 6.3.6 Resale ke dompet yang sudah penuh `maxPerWallet`

## 6.4 Pengujian Waktu Penjualan dan Kuota
- 6.4.1 Mint sebelum `saleStartTime` → `SalesNotStarted` (uji batas tepat `-1` dan `+1` detik)
- 6.4.2 Mint saat `setSalesOpen(false)` → `SalesClosed`
- 6.4.3 `setSaleStartTime` / `setSalesOpen` oleh pihak tak berwenang
- 6.4.4 Lewat `maxPerWallet` → `MaxPerWalletExceeded`
- 6.4.5 Kuota habis → `QuotaExceeded` ← **celah tes baru**
- 6.4.6 Lewat UI/API: beli sebelum waktu dibuka ditolak backend

## 6.5 Verifikasi Kriptografi (hitungan manual)
Ikut gaya contoh teman (tabel Sheets). Catatan: Sheets ga punya keccak256, hitung hash pakai `cast keccak` / viem lalu tampilkan nilai antara di tabel.
- 6.5.1 **EIP-712**: `typeHash` → `structHash` → `domainSeparator` → `digest` → recover signer, cocokkan dengan hasil kontrak. ECDSA secp256k1 asli ga bisa manual, jelasin konsepnya pakai kurva kecil (seperti Gambar 6.8 teman), lalu bandingkan dengan digest asli.
- 6.5.2 **Account abstraction**: turunin alamat dompet dari kunci publik passkey (`CREATE2`, Kernel v3, EntryPoint v0.7); cocokkan dengan alamat yang dihitung ZeroDev.
- 6.5.3 **Passkey P-256**: verifikasi tanda tangan QR (kunci publik X/Y, challenge, signature).
- 6.5.4 **HMAC-SHA256 NIK**: hash dengan vs tanpa pepper, tunjukkan tebak-coba 16 digit gagal tanpa pepper.

## 6.6 Pengujian Pembayaran dan Konsistensi
- 6.6.1 Webhook Midtrans signature SHA-512 salah → ditolak
- 6.6.2 Webhook dikirim dua kali → idempoten (satu mint)
- 6.6.3 Mint gagal → refund otomatis, status MySQL konsisten (aturan MySQL dulu)
- 6.6.4 Beli tanpa token Turnstile → ditolak

## 6.7 Pengujian Kinerja
- 6.7.1 Gas per fungsi (`forge test --gas-report`): `mintTicket`, `listTicket`, `executeResale`, `markUsed`, `registerIdentity`
- 6.7.2 Waktu konfirmasi minting (5–10 percobaan, rata-rata + sebaran)

## 6.8 Rekapitulasi, Batasan, dan Asumsi Ancaman
- 6.8.1 Tabel rekap: jumlah skenario, lulus/gagal, **matriks klaim (K1/K2) × serangan × hasil**.
- 6.8.2 Temuan selama uji dan perbaikannya (ambil dari `TASKS.md`, tulis: temuan → perbaikan → uji ulang).
- 6.8.3 Batasan jujur:
  - Wallet admin = relayer, titik kepercayaan tunggal (kontrak tetap nolak harga ≠ `originalPrice` dan P2P).
  - QR bisa di-screenshot dalam jendela 60 detik.
  - Gerbang manual bergantung petugas (NIK fisik).
  - Hanya Sepolia + Midtrans sandbox; ga ada pen-test mendalam / uji beban.

---

## Checklist bukti (isi pelan-pelan)
- [ ] Nama tes Foundry yang dikutip (sudah ada: P2P, replay, signer palsu, `maxPerWallet`, `SaleStartTimeWindow`, `LocksOriginalPrice`)
- [ ] Tes baru: `markUsed` 2x, `markUsed` non-admin, `QuotaExceeded`
- [ ] 5–6 tx revert Sepolia (hash + screenshot Etherscan "Fail")
- [ ] Tabel gas
- [ ] Tabel hitungan EIP-712, CREATE2, P-256, HMAC di Sheets
- [ ] Screenshot UI/backend: flash sale belum buka, scan QR ditolak, webhook palsu
