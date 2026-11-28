# Backend (NestJS)

Server API sistem tiket NFT. Dia yang ngurus akun, hash NIK, pembayaran Midtrans, upload ke Pinata, dan ngirim semua transaksi ke Sepolia pakai wallet admin.

Jalan di `http://localhost:3001`, semua route diawali `/api`.

## Jalanin

```bash
npm install
npm run db:seed      # isi data awal (db:fresh buat reset dulu)
npm run start:dev    # mode watch
```

Isi `.env` dulu. Daftar variabelnya ada di `README.md` root.

## Struktur folder

| Folder | Isinya |
|---|---|
| `src/auth/` | Daftar, login, OTP email (`MailService`), aktivasi dompet + `registerIdentity` |
| `src/events/` | Event dan kategori: validasi → Pinata → MySQL → on-chain, plus `retry-chain` |
| `src/tickets/` | Beli tiket (Snap, webhook, mint, refund), tiket saya, resale, cek di gerbang. ABI kontrak ada di `ticket-abi.ts` dan `marketplace-abi.ts` |
| `src/customers/`, `src/users/` | Entity `customers` dan `users` |
| `src/common/` | `InternalApiGuard` + decorator `@Public()`, dan `hashNik` (HMAC-SHA256) |
| `src/database/seeds/` | `seed.ts`, `sync-onchain.ts`, `deploy-contract.ts` |

## Endpoint

Semua endpoint wajib bawa header `x-internal-key` (dicek `InternalApiGuard`), kecuali webhook Midtrans.

**Auth** (`/api/auth`)

| Method | Path | Gunanya |
|---|---|---|
| POST | `/register` | Daftar akun + hash NIK, kirim OTP |
| POST | `/verify-otp` | Verifikasi email |
| POST | `/resend-otp` | Kirim ulang OTP |
| POST | `/login` | Login, balikin data user + role |
| POST | `/setup-wallet` | Simpan passkey + alamat dompet, lalu `registerIdentity` |

**Events** (`/api/events`)

| Method | Path | Gunanya |
|---|---|---|
| GET | `/` | Semua event yang `ACTIVE` |
| GET | `/:id` | Detail event |
| GET | `/organizer/:organizersId` | Event milik organizer + statistik |
| GET | `/user/:userId` | Event milik organizer dari id user yang login |
| POST | `/` | Bikin event (multipart, ada gambar) |
| POST | `/:id/retry-chain` | Coba lagi daftarin event yang `FAILED` ke kontrak |

**Tickets** (`/api/tickets`)

| Method | Path | Gunanya |
|---|---|---|
| POST | `/create-snap` | Bikin order + tagihan Midtrans |
| POST | `/midtrans-webhook` | Webhook Midtrans (publik, dicek SHA-512) |
| GET | `/order-status/:orderId` | Status order (sekalian cek ke Midtrans kalau perlu) |
| POST | `/simulate-pay/:orderId` | Pura-pura bayar, mati di production |
| GET | `/my-orders/:walletAddress` | Riwayat pesanan |
| GET | `/my-tickets/:walletAddress` | Tiket milik dompet |
| GET | `/:tokenId`, `/status/:tokenId` | Data / status satu tiket |
| GET | `/resale/active` | Daftar tiket yang lagi dijual |
| GET | `/resale/detail/:listingId` | Detail satu listing |
| POST | `/resale/list`, `/resale/cancel`, `/resale/buy` | Pasang, batal, beli resale |
| GET | `/resale/sold-unseen/:sellerWallet` | Listing terjual yang belum dilihat penjual |
| POST | `/resale/sold-seen` | Tandai popup "terjual" udah dilihat |
| POST | `/verify-dual-scan` | Cek tiket di gerbang (QR + NIK) |
| POST | `/redeem` | Tandai tiket terpakai |

## Skrip

| Skrip | Fungsinya |
|---|---|
| `npm run start:dev` | Jalanin dengan watch |
| `npm test` | Unit test Jest |
| `npm run test:e2e` | Test e2e |
| `npm run lint` | oxlint |
| `npm run db:seed` / `db:fresh` | Isi / reset data awal |
| `npm run deploy:contract` | Deploy dua kontrak ke Sepolia dan sambungin |
| `npm run db:sync-onchain` | Daftarin ulang event + kategori ke kontrak baru |
| `npm run db:sync-identities` | Sinkronin hash NIK aja |

## Aturan penting

- **MySQL dulu, baru blockchain.** Tulis status pending → kirim transaksi → cek `receipt.status` (`waitForSuccess`) → status final.
- `ADMIN_PRIVATE_KEY` jangan pernah keluar dari server.
- Ganti `NIK_HASH_PEPPER` = semua hash NIK lama ga cocok lagi, pengguna harus daftar ulang.
