# Akun Dummy dan Alamat Kontrak

> Catatan kerja buat nyoba aplikasi di lokal / demo sidang. Semua akun di bawah dibuat `npm run db:seed` (`backend/src/database/seeds/seed.ts`).
> Password semua akun = nilai `ORGANIZER_SEED_PASSWORD` di `backend/.env`. Kalau variabel itu ga diisi (kondisi sekarang), password default-nya **`KonserDemo#Surabaya2026`**.
> Ini akun uji, jangan dipakai di server publik.

## Akun per role

| Role | Email | Password | Masuk ke | Catatan |
|---|---|---|---|---|
| Admin | `admin@nftix.com` | `KonserDemo#Surabaya2026` | `/admin/organizers` | Verifikasi pengajuan organizer (setujui / tolak / tangguhkan) |
| Organizer | `admin@eventmaster.com` | `KonserDemo#Surabaya2026` | `/dashboard` | Event Master Pro, status `ACTIVE` |
| Organizer | `admin@konserindo.com` | `KonserDemo#Surabaya2026` | `/dashboard` | Konserindo, status `ACTIVE` |
| Organizer | `admin@jakartalive.com` | `KonserDemo#Surabaya2026` | `/dashboard` | Jakarta Live Entertainment, status `ACTIVE` |
| Pembeli (customer) | `pembeli@nftix.com` | `KonserDemo#Surabaya2026` | `/dashboard` | NIK fiktif `3578010101900001` (yang disimpan cuma hash-nya). Dompet belum aktif |

### Catatan akun organizer

- Akun pembeli dan penyelenggara dipisah. Organizer baru daftar di `/signup` dengan pilihan **Penyelenggara** (tanpa NIK), lalu mengisi pengajuan setelah masuk. Akun pembeli tidak bisa jadi organizer.
- Admin baru ditambahkan lewat menu **Administrator** di panel admin (`/admin/admins`).

### Catatan pembeli demo

- Waktu beli tiket pertama, aplikasi minta **aktivasi dompet pakai passkey** (sidik jari / PIN perangkat). Passkey terikat ke domain, jadi aktivasi di `localhost` cuma bisa dipakai di `localhost`.
- Setelah aktivasi, backend otomatis manggil `registerIdentity` ke kontrak.
- Buat cek di gerbang (scanner organizer), NIK yang diketik harus `3578010101900001`.
- Batas tiket per dompet tiap event = 1, jadi buat nyoba beli lagi di event yang sama perlu akun pembeli lain (daftar lewat `/signup`).

### Pembayaran sandbox

- Midtrans sandbox, kartu uji: `4811 1111 1111 1114`, expiry bebas di masa depan (misal `12/30`), CVV `123`.
- Webhook Midtrans ga bisa sampai ke `localhost`. Status order baru ke-update pas halaman **Pesanan** dibuka (backend ngecek status ke Midtrans), atau pakai ngrok.
- Turnstile pakai test key Cloudflare, jadi selalu lolos otomatis.
- Email (OTP, nota pembelian, keputusan organizer) masuk ke inbox **Mailtrap**, bukan ke email asli.

## Alamat kontrak (Sepolia, chain ID 11155111)

| Kontrak | Alamat |
|---|---|
| `TicketContract` | [`0xF52E81FFb7A3663e4C671642F7C6634d8E5eCB01`](https://sepolia.etherscan.io/address/0xF52E81FFb7A3663e4C671642F7C6634d8E5eCB01) |
| `MarketplaceContract` | [`0xc37FC4af4E0789D92384DD2D08cB9417a4f58531`](https://sepolia.etherscan.io/address/0xc37FC4af4E0789D92384DD2D08cB9417a4f58531) |
| Wallet admin (owner, `systemSigner`, relayer) | [`0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA`](https://sepolia.etherscan.io/address/0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA) |

Di-deploy 30 November 2026, source terverifikasi di Etherscan. Detail cara deploy ulang ada di `docs/kerja/alamat-kontrak.md`.
