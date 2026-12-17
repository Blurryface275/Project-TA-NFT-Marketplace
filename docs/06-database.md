# 06 — Database

Database-nya MySQL, diakses lewat TypeORM dari backend. Gambar ERD resminya ada di `design/erd-nft-final.png`.

Prinsipnya: **blockchain itu sumber kebenaran, MySQL itu catatan kerja dan salinan.** Data yang ada di dua tempat (misalnya pemilik tiket) dipercaya yang di blockchain.

## Hubungan antar tabel

```mermaid
erDiagram
    users ||--o| customers : "punya profil pembeli"
    users ||--o| organizers : "punya profil organizer"
    users ||--o| admins : "punya profil admin"
    admins ||--o{ organizers : "memverifikasi"
    organizers ||--o{ organizer_documents : "melampirkan"
    customers ||--o{ passkey_credentials : "punya"
    customers ||--o{ orders : "bikin"
    organizers ||--o{ events : "bikin"
    events ||--o{ ticket_categories : "punya"
    ticket_categories ||--o{ orders : "dipesan"
    orders ||--o| ticket_cache : "menghasilkan"
    events ||--o{ ticket_cache : "punya"
    ticket_cache ||--o{ resale_listings : "dijual lagi"
```

## Isi tiap tabel

| Tabel | Kolom penting | Catatan |
|---|---|---|
| `users` | `name`, `email` (unik), `password` (bcrypt), `is_email_verified`, `email_verification_token`, `email_verification_expires` | Akun login, dipakai pembeli dan organizer |
| `customers` | `wallet_address` (unik), `identity_status`, `users_id` | Profil pembeli. Dompet masih kosong sebelum aktivasi |
| `kyc_records` | `full_name`, `nik_hash` (unik), `verified_at`, `customers_id` (unik) | Data verifikasi KYC. Cuma hash NIK, tanpa foto KTP. `verified_at` diisi setelah `registerIdentity` sukses |
| `account_recovery_requests` | `customers_id`, `reason`, `nik_matched`, `status` (`PENDING/APPROVED/REJECTED/COMPLETED`), `reviewed_by`, `review_note`, `reviewed_at` | Permintaan "Kehilangan passkey". Disetujui admin → passkey lama dihapus, pengguna daftar passkey baru, alamat dompet tetap |
| `passkey_credentials` | `credential_id`, `public_key_x`, `public_key_y`, `counter`, `customers_id` | Kunci publik passkey. Ikut kehapus kalau customer dihapus |
| `admins` | `users_id` (unik), `is_active`, `created_at` | Admin platform. Admin pertama dari seed, berikutnya ditambahkan lewat menu Kelola Administrator. Tidak dihapus, cukup dinonaktifkan |
| `organizers` | `organization_name`, `status` (`PENDING/ACTIVE/REJECTED/SUSPENDED`), `organizer_type` (`INDIVIDUAL/BUSINESS`), `nib`, `npwp_hash` (HMAC-SHA256 dengan `NPWP_HASH_PEPPER`), `npwp_last4`, `address`, `phone`, `rejection_reason`, `submitted_at`, `verified_by` (→ `admins`), `verified_at`, `users_id` (unik) | Pengajuan organizer. Cuma status `ACTIVE` yang dapat role ORGANIZER dan boleh bikin event. Yang ditolak bisa ajukan ulang (baris yang sama balik ke `PENDING`) |
| `organizer_documents` | `doc_type` (`AKTA/NPWP/KTP`), `file_path` (nama acak UUID), `original_name`, `mime_type`, `size`, `organizers_id` | Dokumen sementara. Baris dan filenya dihapus begitu admin memutuskan |
| `events` | `on_chain_event_id`, `event_name`, `start_date`, `venue_location`, `category`, `capacity`, `image_ipfs_cid`, `metadata_uri`, `max_per_wallet`, `sale_start_time`, `sale_end_time`, `chain_status`, `organizers_id` | Data lengkap event |
| `ticket_categories` | `name`, `price`, `quota`, `events_id` | Kategori tiket (VIP, Festival, dll) |
| `orders` | `amount`, `total_price`, `admin_fee`, `midtrans_transaction_id` (unik), `status`, `tx_hash`, `customers_id`, `ticket_categories_id` | Pesanan tiket reguler |
| `ticket_cache` | `token_id`, `owner_wallet`, `original_price`, `used`, `seat_number`, `synced_at`, `events_id`, `orders_id` | Salinan data tiket dari blockchain biar halaman cepat |
| `resale_listings` | `seller_wallet`, `locked_price`, `status`, `buyer_wallet`, `admin_fee`, `seller_fee`, `seller_proceeds`, `buyer_midtrans_transaction_id`, `locked_until`, `seller_notified_at`, `ticket_cache_token_id` | Tiket yang dijual lagi |
| `notifications` | `users_id`, `type`, `title`, `message`, `link`, `reference_id`, `is_read`, `read_at`, `created_at` | Riwayat notifikasi pengguna. Unik `(users_id, type, reference_id)` biar webhook ganda ga bikin notifikasi dobel. Ditulis setelah status final tersimpan, gagal nulis notifikasi ga ngebatalin transaksi |

NIK asli ga ada di tabel mana pun. Yang ada cuma `nik_hash`, hasil HMAC-SHA256 pakai `NIK_HASH_PEPPER`.

## Status-status penting

Status ini yang bikin aturan "MySQL dulu, baru blockchain" bisa jalan.

**`events.chain_status`**

| Status | Artinya |
|---|---|
| `PENDING` | Udah tersimpan di MySQL, lagi didaftarin ke kontrak |
| `ACTIVE` | Udah ada on-chain, tiketnya bisa dibeli |
| `FAILED` | Gagal on-chain, bisa dicoba lagi lewat `POST /api/events/:id/retry-chain` |

Katalog cuma nampilin event yang `ACTIVE`.

**`customers.identity_status`**

| Status | Artinya |
|---|---|
| `PENDING` | Dompet udah dibuat, hash NIK lagi didaftarin ke kontrak |
| `ACTIVE` | Hash NIK udah tercatat on-chain |
| `FAILED` | Gagal. Passkey dan dompet dihapus, pengguna aktivasi ulang |

**`orders.status`**

| Status | Artinya |
|---|---|
| `pending` | Tagihan Midtrans udah dibuat, nunggu dibayar |
| `minting` | Udah bayar, transaksi cetak lagi dikirim |
| `paid` | Tiket udah tercetak |
| `failed` | Udah dibayar, tapi refund otomatis gagal dan perlu diproses manual |
| `cancelled` | Ga dibayar: batal, ditolak, atau kedaluwarsa |
| `refunded` | Cetak gagal setelah bayar, uangnya dikembalikan |

**`resale_listings.status`**

| Status | Artinya |
|---|---|
| `PENDING` | Lagi didaftarin ke marketplace on-chain |
| `ACTIVE` | Lagi dijual |
| `LOCKED` | Lagi ditahan buat satu pembeli yang lagi bayar (sampai `locked_until`) |
| `TRANSFERRING` | Udah dibayar, NFT lagi dipindah |
| `SOLD` | Udah pindah ke pembeli |
| `CANCELLING` | Lagi dibatalin on-chain |
| `CANCELLED` | Batal, tiket tetap di penjual |
| `FAILED` | Gagal on-chain |

## Biar ga dobel dan ga rebutan

- `midtrans_transaction_id` unik, jadi webhook yang dateng dua kali ga bikin order baru.
- Waktu bikin order, baris customer dikunci dulu (*pessimistic lock*), biar dua klik beli barengan ga lolos dua-duanya.
- Proses resale per tiket dijalanin satu-satu (`withTicketLock`), biar listing, batal, dan beli ga tabrakan.
- Waktu cek tiket di gerbang, baris tiket dikunci sebelum diubah jadi terpakai.

## Data awal

`npm run db:seed` ngisi akun admin (`admin@nftix.com`), akun organizer berstatus `ACTIVE`, contoh event, dan kategori. Password akun seed diambil dari `ORGANIZER_SEED_PASSWORD`. `npm run db:fresh` buat ngosongin dulu lalu isi ulang.
