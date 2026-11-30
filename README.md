# Sistem Jual Beli Tiket Event Berbasis NFT

> Tugas Akhir Teknik Informatika (Network & Cyber Security), Universitas Surabaya, 2026
> Benedictus Leonardo Edward Stephen Sugianto (NRP 160423176)
> Pembimbing: Maya Hilda Lestari Louk & Dr. Daniel Soesanto

Ini aplikasi web buat jual beli tiket event. Bedanya sama situs tiket biasa: setiap tiket itu satu NFT (ERC-721) di Ethereum Sepolia Testnet. Tujuannya dua, **tiket ga bisa dipalsuin** dan **calo ga bisa naikin harga** di pasar sekunder.

Pembeli ga perlu ngerti kripto. Bayarnya pakai rupiah (Midtrans sandbox), dompetnya dibuat otomatis dari passkey (sidik jari / Face ID / PIN perangkat), dan gas fee dibayarin sistem.

## Aturan utama sistem

1. **1 NFT = 1 tiket.** Siapa pemilik tiket bisa dicek langsung di blockchain (`ownerOf`).
2. **Harga resale dikunci.** Tiket cuma bisa dijual lagi seharga `originalPrice`, harga waktu pertama dibeli. Ga bisa lebih mahal sepeser pun.
3. **Transfer cuma lewat marketplace resmi.** Kontrak tiket menolak semua perpindahan NFT yang bukan dari `MarketplaceContract` (override `_update`).
4. **Gas dibayar wallet admin.** Semua transaksi on-chain dikirim backend pakai wallet admin. Biayanya ditutup dari biaya admin yang dibayar pembeli.
5. **Identitas pakai hash NIK.** NIK diubah jadi hash HMAC-SHA256 (pakai *pepper* rahasia server). Yang disimpan cuma hash-nya, di MySQL dan di kontrak (`userIdentities`). NIK asli dan foto KTP ga pernah disimpan.
6. **MySQL dulu, baru blockchain.** Setiap proses nulis ke MySQL dengan status "pending" dulu, baru kirim transaksi on-chain, lalu statusnya diupdate jadi sukses atau gagal. Ini aturan dari dosen pembimbing.

Acuan resmi: Proposal dan Laporan TA di folder `dokumen/`. Penjelasan yang lebih santai ada di [docs/](docs/README.md).

## Gambaran arsitektur

```
Frontend (Next.js, :3000)  ──REST──>  Backend (NestJS, :3001)
  daftar/login, passkey,                 auth + OTP email, hash NIK,
  Turnstile, Midtrans Snap,              Midtrans + webhook, tanda tangan EIP-712,
  tiket saya + QR, resale,               wallet admin kirim transaksi,
  scanner gerbang                        Turnstile siteverify, upload Pinata
                                            │            │             │
                                          MySQL    Sepolia (Alchemy)   IPFS (Pinata)
                                                   TicketContract
                                                   MarketplaceContract
```

| Folder | Isinya |
|---|---|
| [contracts/](contracts/) | Proyek Foundry: `TicketContract.sol`, `MarketplaceContract.sol`, unit test, skrip deploy |
| [backend/](backend/) | NestJS 12 + TypeORM (MySQL). Modul `auth`, `events`, `tickets`, `customers`, `users` |
| [frontend/](frontend/) | Next.js 16 (App Router) + ZeroDev SDK + viem |
| [docs/](docs/) | Penjelasan sistem versi santai |
| [design/](design/) | ERD, diagram Bab 4, kerangka subbab desain keamanan data |
| `dokumen/` | Proposal dan Laporan TA (patokan resmi) |

## Status fitur (30 November 2026)

✅ jalan · 🚧 sebagian · ❌ belum ada

| Fitur | Status | Catatan |
|---|:---:|---|
| Daftar akun (nama, email, password, NIK) + OTP email | ✅ | `backend/src/auth/` |
| Login email + password, sesi cookie terenkripsi | ✅ | Role `CUSTOMER` / `ORGANIZER` / `ADMIN` |
| Ajukan diri jadi organizer + verifikasi admin | ✅ | `/dashboard/organizer/apply`, panel admin `/admin/organizers`, email keputusan via Mailtrap |
| Aktivasi dompet pakai passkey (alamat dihitung ZeroDev) | ✅ | `POST /api/auth/setup-wallet` |
| Daftar hash NIK ke kontrak (`registerIdentity`) | ✅ | Jalan otomatis waktu aktivasi dompet |
| Organizer bikin event + kategori (MySQL dulu, lalu on-chain) | ✅ | Ada `POST /api/events/:id/retry-chain` kalau on-chain gagal |
| Gambar + metadata tiket ke IPFS Pinata | ✅ | `events.service.ts` |
| Beli tiket: Turnstile → Midtrans → mint pakai izin EIP-712 | ✅ | `/dashboard/buy` |
| Flash sale (gerbang waktu + hitung mundur) | ✅ | `/dashboard/flash-sale`, dicek di backend |
| Batas tiket per dompet (`maxPerWallet`) | ✅ | Dicek backend sebelum bayar, dijaga juga di kontrak |
| Refund otomatis kalau mint gagal setelah bayar | ✅ | Status order `refunded` |
| Tiket saya + QR dinamis 60 detik (ditandatangani passkey) | ✅ | `/dashboard/tickets` |
| Resale: pasang, batal, beli lewat Midtrans | ✅ | `/dashboard/resale` |
| Dana hasil resale buat penjual | ✅ | Dana bersih dicatat di DB + popup ke penjual. Ga ada pencairan uang beneran (sandbox) |
| Cek tiket di gerbang (QR + NIK → `markUsed`) | ✅ | `/dashboard/verify`, khusus organizer |
| Nota pembelian via email | ✅ | Dikirim lewat Mailtrap setelah tiket reguler / resale masuk dompet |
| Tombol "coba lagi" di UI untuk event yang gagal on-chain | ❌ | Endpoint backend sudah ada |
| Notifikasi pengguna (tabel `notifications`) | ✅ | Lonceng di navbar + `/dashboard/notifications`: pembelian, refund, resale, tiket dipakai, keputusan organizer |

## Yang perlu disiapin

- Node.js >= 20
- MySQL (port 3306)
- Foundry (`forge`, `cast`, `anvil`)
- Akun: Alchemy (RPC Sepolia), ZeroDev, Midtrans Sandbox, SMTP (misalnya Mailtrap), Cloudflare Turnstile, Pinata
- Wallet admin Sepolia yang ada ETH testnet-nya (dipakai buat deploy, kirim transaksi, dan jadi `systemSigner`)

## Isi file `.env`

File `.env` ga ikut di-commit. Bikin sendiri.

### `backend/.env`

| Variabel | Buat apa |
|---|---|
| `PORT` | Port API (default `3001`) |
| `FRONTEND_ORIGINS` | Origin yang boleh akses (CORS), pisahkan pakai koma |
| `FRONTEND_URL` | URL frontend yang dibuka pengguna (mis. URL ngrok). Midtrans mengarahkan balik ke `/dashboard/orders` setelah bayar. Default `http://localhost:3000` |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | Koneksi MySQL |
| `SEPOLIA_RPC_URL` | RPC Alchemy Sepolia |
| `ADMIN_PRIVATE_KEY` | Kunci wallet admin (pengirim transaksi + `systemSigner`) |
| `TICKET_CONTRACT_ADDRESS`, `MARKETPLACE_CONTRACT_ADDRESS` | Alamat kontrak hasil deploy |
| `INTERNAL_API_KEY` | Kunci rahasia antara frontend dan backend (`InternalApiGuard`), harus sama di dua sisi |
| `NIK_HASH_PEPPER` | Pepper rahasia buat hash NIK. Kalau diganti, semua hash lama ga cocok lagi |
| `NPWP_HASH_PEPPER` | Pepper rahasia buat hash NPWP organizer, wajib beda dari `NIK_HASH_PEPPER` (minimal 32 karakter acak) |
| `MIDTRANS_SERVER_KEY` | Server key Midtrans Sandbox |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM` | SMTP untuk kirim OTP |
| `TURNSTILE_SECRET_KEY` | Secret Turnstile. Kalau kosong, backend melewati cek bot (cuma buat development) |
| `PINATA_JWT`, `PINATA_GATEWAY` | Upload dan gateway IPFS |
| `ORGANIZER_SEED_PASSWORD` | Opsional, password akun organizer hasil seed |

### `frontend/.env.local`

| Variabel | Buat apa |
|---|---|
| `BACKEND_URL` | URL backend, misalnya `http://localhost:3001` |
| `INTERNAL_API_KEY` | Sama persis dengan backend |
| `SESSION_SECRET` | Kunci enkripsi cookie sesi |
| `NEXT_PUBLIC_ZERODEV_RPC` | RPC ZeroDev (buat hitung alamat smart account) |
| `NEXT_PUBLIC_PASSKEY_SERVER_URL` | Passkey server ZeroDev |
| `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY` | Client key Midtrans Sandbox |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Site key Turnstile |
| `NEXT_PUBLIC_PINATA_GATEWAY` | Gateway buat nampilin gambar IPFS |

### `contracts/.env`

`SEPOLIA_RPC_URL`, `PRIVATE_KEY`, `ETHERSCAN_API_KEY` (buat `forge script` dan verifikasi kontrak).

> ⚠️ Jangan pernah commit private key. Pakai wallet khusus testnet.

## Cara jalanin di lokal

```bash
# 1. Kontrak: build dan test
cd contracts
forge build
forge test

# 2. Backend
cd ../backend
npm install
npm run db:seed          # isi data awal (db:fresh kalau mau reset)
npm run start:dev        # http://localhost:3001

# 3. Frontend (terminal lain)
cd frontend
npm install
npm run dev              # http://localhost:3000
npm run dev:https        # HTTPS lokal, berguna buat coba passkey dari HP
```

Skrip backend lain:

| Skrip | Fungsinya |
|---|---|
| `npm run deploy:contract` | Deploy dua kontrak ke Sepolia, set `systemSigner`, sambungkan marketplace |
| `npm run db:sync-onchain` | Daftarin ulang event dan kategori dari DB ke kontrak baru |
| `npm run db:sync-identities` | Cuma sinkronin hash NIK ke `userIdentities` |
| `npm test` / `npm run test:e2e` | Unit test Jest / e2e |
| `npm run lint` | oxlint |

Waktu development tanpa webhook publik, ada `POST /api/tickets/simulate-pay/:orderId` buat pura-pura bayar. Endpoint ini mati otomatis kalau `NODE_ENV=production`.

## Deploy ulang kontrak

Kalau kontrak berubah, alamat lama udah ga kepake. Urutannya:

1. `cd contracts && forge test`, pastiin semua lulus.
2. `cd backend && npm run deploy:contract`, catat alamat yang keluar.
3. Ganti `TICKET_CONTRACT_ADDRESS` dan `MARKETPLACE_CONTRACT_ADDRESS` di `backend/.env`.
4. `npm run db:sync-onchain` buat daftarin ulang event dan kategori.
5. `npm run db:sync-identities` kalau hash NIK pengguna lama juga perlu dipindah.
6. Restart backend dan frontend.
7. Catat alamat baru di [docs/kerja/alamat-kontrak.md](docs/kerja/alamat-kontrak.md).

## Pengujian

| Bagian | Perintah | Yang dites |
|---|---|---|
| Kontrak | `cd contracts && forge test` (`--gas-report` buat ukur gas) | 44 test: mint EIP-712, transfer cuma lewat marketplace, kunci harga, identitas, `maxPerWallet`, flash sale |
| Backend | `cd backend && npm test` | Service dan controller (Jest) |
| Frontend | `cd frontend && npm test` | Auth dan panggilan ke backend (`node --test`) |

## Jaringan

- Ethereum Sepolia Testnet, Chain ID `11155111`
- Alamat kontrak yang aktif ada di [docs/kerja/alamat-kontrak.md](docs/kerja/alamat-kontrak.md). Cek di [sepolia.etherscan.io](https://sepolia.etherscan.io).
