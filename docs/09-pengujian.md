# 09 — Pengujian

## Uji rem, bukan cuma uji gas

Mobil yang "bisa jalan" belum tentu aman. Yang penting: **bisa berhenti**.

Sistem ini juga gitu. Yang ngebuktiin nilainya bukan "tiket bisa dicetak", tapi "tiket palsu **ga bisa** dicetak, harga calo **ga bisa** dipasang, tiket **ga bisa** diselundupin lewat pintu belakang". Skenario "harus gagal" sama pentingnya dengan "harus berhasil".

## Dua jenis pengujian

| | Verifikasi | Validasi |
|---|---|---|
| Pertanyaannya | Udah dibangun **dengan benar**? | Orang **bisa makenya**? |
| Caranya | Test otomatis, uji keamanan, pengukuran | Orang beneran nyoba, lalu isi kuesioner SUS |

## Yang wajib ada (dari metodologi Proposal)

1. Uji fungsional **tiga alur utama**: daftar, beli, jual lagi. Ditambah cek tiket di gerbang.
2. Uji keamanan: coba **mindahin tiket di luar marketplace**, harus gagal.
3. Uji keamanan: coba **ngelanggar harga terkunci**, harus gagal.
4. **Bukti kepemilikan** NFT lewat blockchain.
5. **Gas** tiap fungsi kontrak.
6. **Waktu konfirmasi** cetak tiket.
7. Uji ke **pengguna beneran** pakai skenario pembelian.
8. **Kuesioner SUS**.

## Test otomatis yang udah ada

**Kontrak (Foundry) — 44 test, `contracts/test/`**

- `TicketContract.t.sol` (33 test): bikin event dan kategori (termasuk semua alasan ditolak), buka-tutup penjualan, set marketplace dan `systemSigner`, cetak dengan tanda tangan EIP-712 (tanda tangan salah, nonce dipakai ulang, `systemSigner` belum diset, lewat `maxPerWallet`), dan `registerIdentity`.
- `MarketplaceContract.t.sol` (11 test): transfer langsung di luar marketplace ditolak, marketplace otomatis diizinkan, harga listing = `originalPrice`, bukan relayer / bukan pemilik / event lewat ditolak, `executeResale` sukses dan update `walletPurchases`, tiket yang dipakai selama di-list ga bisa dijual, pembeli lewat `maxPerWallet` ditolak, batal listing, dan cetak sebelum jam flash sale ditolak.

Yang **belum** ada test-nya: `markUsed` (tiket dipakai dua kali, yang manggil bukan pemilik/organizer) dan kuota kategori habis (`QuotaExceeded`). Dua ini sebaiknya ditambah sebelum Bab 6.

**Backend (Jest) — `backend/src/**/*.spec.ts`**

- `auth.service.spec.ts`: daftar, login, OTP, aktivasi dompet.
- `tickets.service.spec.ts`: bikin tagihan, webhook, cetak, refund, resale, cek di gerbang.
- `events.service.spec.ts`: bikin event, alur status `chain_status`.
- `internal-api-guard.spec.ts`, `nik-hash.spec.ts`, `tickets.controller.spec.ts`.

**Frontend** — `frontend/tests/auth-and-backend.test.ts` (`node --test`): auth dan panggilan ke backend.

## Cara jalanin

```bash
# kontrak (dari Git Bash, Foundry ada di ~/.foundry/bin)
cd contracts
forge test               # semua test
forge test -vvv          # dengan detail kalau gagal
forge test --gas-report  # laporan gas per fungsi
forge snapshot           # simpan gas per test ke .gas-snapshot

# backend
cd backend
npm test

# frontend
cd frontend
npm test
```

## Uji di Sepolia (bukti buat Bab 6)

Test lokal belum cukup. Buat buku, tiap uji keamanan juga dijalanin di Sepolia dan **hash transaksinya dicatat**:

| Uji | Hasil yang diharapkan |
|---|---|
| `transferFrom` langsung dari dompet pemilik ke dompet lain | Revert `TransferNotAllowed` |
| Pasang listing dengan harga lain | Ga mungkin, `listTicket` ga punya parameter harga. Harga di listing = `originalPrice` |
| `mintTicket` tanpa tanda tangan backend / tanda tangan dipakai ulang | Revert `InvalidSignature` / `NonceAlreadyUsed` |
| Beli melebihi `maxPerWallet` | Revert `MaxPerWalletExceeded` (dan ditolak backend sebelum bayar) |
| Scan tiket yang udah dipakai | Ditolak, `TicketAlreadyUsed` |
| Scan pakai NIK orang lain | Ditolak, hash ga cocok |

Format dokumentasi yang disarankan: tabel manual per skenario (langkah → hasil yang diharapkan → hasil nyata + screenshot + hash transaksi), ditambah lampiran hasil test otomatis.

## Kuesioner SUS

Responden nyoba skenario pembelian, terus ngisi 10 pertanyaan standar SUS. Pakai terjemahan bahasa Indonesia yang sumbernya jelas, jangan nerjemahin sendiri.

Catatan teknis: passkey terikat ke domain. Akun yang dibikin di `localhost` ga bisa dipakai di domain lain, jadi responden harus daftar langsung di alamat yang dipakai waktu uji.
