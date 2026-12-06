# Sidang 08 — Cek Tiket di Gerbang

## Pertanyaan

1. Isi QR apa saja, dan kenapa berubah tiap 60 detik?
2. Petugas scan QR lalu ketik NIK. Apa saja yang dicek backend, dan data apa yang diambil dari blockchain?
3. Dua petugas di dua pintu scan QR yang sama di detik yang sama. Bagaimana supaya hanya satu yang lolos?

Kode: QR dibuat di [TicketCard.tsx:218](../frontend/src/app/dashboard/tickets/TicketCard.tsx), dicek di `verifyDualScanGate` [tickets.service.ts:509](../backend/src/tickets/tickets.service.ts).

---

## 1. Isi QR

Perangkat menandatangani teks ini pakai passkey (`navigator.credentials.get`):

```
NFTIX-AUTH:Token#<tokenId>:Owner#<wallet>:Nonce#<acak>:Time#<waktu ISO>
```

QR membawa:
- `tokenId`, `walletAddress`, `nonce`, `signedAt`,
- bukti WebAuthn: `signature`, `authenticatorData`, `clientDataJSON`, `credentialId`.

**Tidak ada harga atau kategori.**

**Kenapa 60 detik:** supaya screenshot QR cepat basi. Untuk membuat QR baru, orang butuh passkey di HP pemilik asli.

## 2. Urutan cek

Dari blockchain diambil tiga hal (`tokenId` sendiri datang dari QR):
- `ownerOf(tokenId)`: pemilik sah sekarang,
- `used` dan `eventId`,
- `getUserIdentity(owner)`: hash NIK pemilik.

| # | Cek | Sumber |
|---|---|---|
| 1 | Umur QR ≤ 60 detik, data WebAuthn lengkap | QR |
| 2 | Tiket belum `used` | MySQL (cepat) |
| 3 | Event tiket milik organizer yang sedang scan | MySQL |
| 4 | Tiket belum `used` | **on-chain** |
| 5 | Wallet di QR = `ownerOf` | **on-chain** |
| 6 | HMAC NIK dari KTP = `userIdentities[owner]` | **on-chain** |
| 7 | Challenge disusun ulang dan harus cocok, flag kehadiran pengguna aktif | QR |
| 8 | Tanda tangan P-256 valid terhadap public key tersimpan | MySQL (`passkey_credentials`) |
| 9 | Tandai `used` | MySQL, lalu `markUsed` on-chain |

> "Gerbang memakai dua faktor: sesuatu yang dimiliki (passkey di HP, dibuktikan lewat tanda tangan QR) dan identitas fisik (NIK di KTP). Kepemilikan dan hash NIK dibaca dari blockchain, bukan MySQL, jadi kalau database diubah, gerbang tetap mengikuti data on-chain."

## 3. Scan bersamaan: conditional update

```sql
UPDATE ticket_cache SET used = 1 WHERE tokenId = ? AND used = 0
```

([tickets.service.ts:815](../backend/src/tickets/tickets.service.ts))

- Petugas pertama: `affected = 1` → lanjut `markUsed`.
- Petugas kedua: `affected = 0` → ditolak "sedang atau sudah diproses di gerbang lain".

**Ini bukan pessimistic lock.** Tidak ada baris yang dikunci lebih dulu. Namanya *conditional update* (*compare-and-set*), pola yang sama dengan klaim `PENDING` → `MINTING` di webhook. Komentar di kode ([:812](../backend/src/tickets/tickets.service.ts)) menyebut "Pessimistic", sebaiknya dibetulkan.

| | Pessimistic lock | Conditional update |
|---|---|---|
| Cara | Kunci baris dulu (`FOR UPDATE`), baru baca dan tulis | Tulis langsung dengan syarat |
| Dipakai di | Hitung kuota saat beli tiket | Status `used` di gerbang, klaim webhook |
| Alasan | Perlu membaca banyak baris secara konsisten | Cukup satu baris, database menjamin satu pemenang |

**Jalur gagal:** kalau `markUsed` on-chain gagal, `used` di MySQL dikembalikan ke 0 ([tickets.service.ts:855](../backend/src/tickets/tickets.service.ts)), jadi pengunjung bisa di-scan ulang.

---

## Pertanyaan susulan yang mungkin

- **"`nonce` di QR tidak dicatat server. Dalam 60 detik, screenshot QR bisa dipakai dua kali?"**
  Bisa dikirim ulang, tapi ditolak karena `used` sudah 1. Orang yang membawa screenshot juga tetap butuh KTP pemilik asli.
