# Laporan perbaikan bug audit #5, #6, dan #7

**Pembuatan event yang macet, pendaftaran identitas on-chain, dan hash NIK yang bisa ditebak**

| | |
|---|---|
| **Status** | #5 dan #7 diperbaiki (22 November 2026, belum di-commit). #6 sudah diperbaiki sebelumnya di commit `7f608d3`. |
| **Scope** | `backend/src/events/`, `backend/src/auth/auth.service.ts`, `backend/src/tickets/tickets.service.ts`, `backend/src/common/nik-hash.ts` |
| **Related** | [28-audit-bug-list.md](28-audit-bug-list.md), [27-backend-trust-boundary-and-internal-api-guard.md](27-backend-trust-boundary-and-internal-api-guard.md) |
| **Verifikasi** | `npx tsc --noEmit` bersih, `npx jest` 6 suite lulus, ditambah `nik-hash.spec.ts`. Belum diuji di Sepolia. |

---

## 1. Ringkasan

| Bug | Masalah | Perbaikan |
|---|---|---|
| #5 | Event yang setengah terdaftar on-chain membuat `on_chain_event_id` berikutnya bentrok, sehingga **semua** pembuatan event setelahnya gagal. | Event ditulis ke MySQL dulu dengan status `PENDING`, lalu dikirim ke Sepolia, lalu ditandai `ACTIVE` atau `FAILED`. Ada endpoint retry yang aman diulang. |
| #6 | Hash NIK tidak pernah ditulis ke `userIdentities` on-chain. | Sudah ditangani di commit `7f608d3`: `setupWallet` memanggil `registerIdentity(wallet, nikHash)` dan memeriksa `receipt.status`. Tidak ada perubahan baru. |
| #7 | `keccak256(NIK)` bisa dibalik dengan brute force karena NIK hanya 16 digit berpola. | Hash diganti menjadi `HMAC-SHA256(NIK_HASH_PEPPER, NIK)`. Pepper rahasia hanya ada di server. |

---

## 2. Bug #5 — Pembuatan event macet

### 2.1 Akar masalah

Sebelumnya urutannya **chain dulu, baru MySQL**. `on_chain_event_id` dihitung dari `MAX(on_chain_event_id)` di MySQL.

Jika `createEvent` sukses on-chain tetapi `addCategory` kedua gagal, maka:

1. Event #5 sudah ada di kontrak, tetapi tidak ada baris di MySQL.
2. Percobaan berikutnya menghitung `MAX + 1` = 5 lagi.
3. `createEvent(5, ...)` revert dengan `EventAlreadyExists`.
4. Ini berulang selamanya. Organizer tidak bisa membuat event apa pun sampai database diperbaiki manual.

```mermaid
sequenceDiagram
    participant BE as Backend
    participant SC as TicketContract
    participant DB as MySQL
    Note over BE,DB: SEBELUM (chain dulu)
    BE->>SC: createEvent(5) ✅
    BE->>SC: addCategory(5, 10) ❌ gagal
    Note over DB: tidak ada baris, MAX tetap 4
    BE->>SC: percobaan baru: createEvent(5)
    SC-->>BE: revert EventAlreadyExists ❌ (macet permanen)
```

Urutan lama juga melanggar aturan pembimbing: **setiap proses menulis ke MySQL dulu, baru mengirim transaksi on-chain**.

### 2.2 Perbaikan

Event memiliki kolom baru `chain_status` (`PENDING` / `ACTIVE` / `FAILED`) dan `metadata_uri`.

```mermaid
sequenceDiagram
    participant BE as Backend
    participant DB as MySQL
    participant SC as TicketContract
    Note over BE,SC: SESUDAH (MySQL dulu)
    BE->>DB: INSERT event #5 status PENDING + kategori
    BE->>SC: createEvent(5)
    BE->>SC: addCategory(5, 10), addCategory(5, 11)
    alt semua sukses
        BE->>DB: UPDATE status = ACTIVE
    else ada yang gagal
        BE->>DB: UPDATE status = FAILED (baris tetap ada)
        Note over DB: MAX sekarang 5, event berikutnya dapat ID 6
    end
    Note over BE,SC: Retry: POST /api/events/:id/retry-chain
    BE->>SC: createEvent(5) → EventAlreadyExists = dianggap selesai
    BE->>SC: addCategory(5, 10) → CategoryAlreadyExist = dianggap selesai
    BE->>SC: addCategory(5, 11) ✅ hanya yang belum ada
    BE->>DB: UPDATE status = ACTIVE
```

Inti perbaikan:

- **ID tidak pernah dipakai ulang.** Baris `PENDING`/`FAILED` tetap ada di MySQL, jadi `MAX(on_chain_event_id)` ikut menghitungnya.
- **Retry idempoten.** `syncEventToChain` membaca revert custom error dari kontrak (`EventAlreadyExists`, `CategoryAlreadyExist`) lewat `ContractFunctionRevertedError` viem. Langkah yang sudah sukses dilewati. Kedua error ditambahkan ke `TICKET_CONTRACT_ABI` agar viem bisa men-decode namanya.
- **`metadata_uri` disimpan** supaya retry bisa mengirim ulang `createEvent` dengan URI metadata Pinata yang sama.
- **Event yang belum aktif disembunyikan.** `findAll()` (katalog publik) hanya mengembalikan `ACTIVE`. `createSnapTransaction` menolak pembelian untuk event yang belum `ACTIVE`. Dashboard organizer tetap menampilkan semua status.
- **Pin Pinata** hanya di-unpin bila transaksi MySQL gagal. Bila chain gagal, pin dibiarkan karena retry masih memerlukannya.

### 2.3 Berkas yang berubah

| Berkas | Perubahan |
|---|---|
| `events/entities/event.entity.ts` | Enum `EventChainStatus`, kolom `chain_status` (default `ACTIVE` agar event lama tetap tampil) dan `metadata_uri` |
| `events/events.service.ts` | `create()` urutan MySQL → chain; method baru `retryChainSync()`, `syncEventToChain()`, `isContractRevert()`; filter `findAll()` |
| `events/events.controller.ts` | `POST /api/events/:id/retry-chain` (dilindungi `InternalApiGuard` seperti route lain) |
| `tickets/ticket-abi.ts` | Entri `error EventAlreadyExists` dan `error CategoryAlreadyExist` |
| `tickets/tickets.service.ts` | Tolak `createSnapTransaction` untuk event non-`ACTIVE` |
| `events/events.service.spec.ts` | Test urutan diganti ke MySQL-first, ditambah test status `FAILED` dan dua test retry |

Kolom baru dibuat otomatis oleh TypeORM karena `synchronize: true` di `app.module.ts`.

---

## 3. Bug #6 — `registerIdentity` tidak dipanggil

Sudah diperbaiki sebelum laporan ini, di commit `7f608d3` (*add identity registration to smart contract during user registration*). Saat `setupWallet` dijalankan, backend memanggil `registerIdentity(walletAddress, nikHash)` di `TicketContract`. Jika receipt berstatus `reverted`, request dibatalkan dan transaksi MySQL di-rollback. Script `database/seeds/sync-onchain.ts` juga mendaftarkan identitas untuk customer lama yang sudah punya wallet.

Sesuai CLAUDE.md Alur 1 langkah 4, kebutuhan "hash NIK wajib on-chain" sudah terpenuhi. Tidak ada perubahan kode baru untuk #6.

---

## 4. Bug #7 — Hash NIK bisa ditebak

### 4.1 Akar masalah

NIK hanya 16 digit dan strukturnya bisa ditebak:

| Posisi | Isi | Jumlah kemungkinan |
|---|---|---|
| 1–6 | Kode wilayah (provinsi, kab/kota, kecamatan) | Sekitar 7.000 kecamatan |
| 7–12 | Tanggal lahir `DDMMYY` (perempuan: tanggal + 40) | Sekitar 36.500 per abad |
| 13–16 | Nomor urut | Biasanya kecil, `0001`–`0050` |

Totalnya sekitar 10¹⁰ kandidat. Itu bisa dicoba semua dalam hitungan jam di GPU biasa. `userIdentities` di Sepolia bersifat publik, jadi siapa pun bisa membaca hash lalu mencari NIK aslinya. Prinsip "NIK mentah tidak disimpan" (UU PDP) jadi tidak berarti.

### 4.2 Perbaikan

```mermaid
flowchart LR
    subgraph Sebelum
        A1[NIK] --> B1["keccak256(NIK)"] --> C1[(Sepolia publik)]
        X1[Penyerang] -- "coba 10¹⁰ NIK<br/>tanpa rahasia" --> B1
    end
    subgraph Sesudah
        A2[NIK] --> B2["HMAC-SHA256(pepper, NIK)"] --> C2[(Sepolia publik)]
        P[NIK_HASH_PEPPER<br/>hanya di backend/.env] --> B2
        X2[Penyerang] -. "tanpa pepper<br/>tidak bisa menghitung" .-> B2
    end
```

- Fungsi baru `hashNik(nik, pepper)` di `backend/src/common/nik-hash.ts` menghasilkan `bytes32` sehingga tetap cocok dengan `mapping(address => bytes32) userIdentities`. Kontrak tidak berubah.
- Pepper dibaca dari `NIK_HASH_PEPPER`. Jika kosong atau kurang dari 32 karakter, fungsi melempar error (*fail-closed*), jadi tidak ada fallback diam-diam ke hash lemah.
- Dipakai di dua tempat yang harus menghasilkan hash yang sama: registrasi (`AuthService.register`) dan gerbang check-in (`TicketsService.verifyDualScanGate`).
- `NIK_HASH_PEPPER` acak 64 karakter heks sudah ditambahkan ke `backend/.env`. File ini sudah masuk `.gitignore`.

### 4.3 Dampak ke data lama (wajib dibaca)

Hash lama (`keccak256`) di tabel `customers.nik_hash` dan di `userIdentities` on-chain **tidak cocok lagi** dengan hash baru. NIK mentah tidak disimpan, jadi hash lama tidak bisa dikonversi otomatis. Akibatnya untuk akun yang terdaftar sebelum perbaikan ini:

1. Check-in di gerbang akan menolak NIK mereka.
2. Cek anti-Sybil (1 NIK = 1 akun) tidak mendeteksi NIK yang sama bila didaftarkan ulang.

Karena masih di lingkungan uji (Sepolia + MySQL lokal), jalan termudah adalah **reset data customer uji lalu registrasi ulang**. `registerIdentity` di kontrak boleh menimpa nilai lama (`userIdentities[user] = nikHash`), jadi wallet yang sama bisa didaftarkan ulang dengan hash baru.

**Jangan mengganti `NIK_HASH_PEPPER` setelah ada pengguna terdaftar.** Mengganti pepper menimbulkan masalah yang sama seperti di atas. Untuk produksi, pepper disimpan di secret manager, bukan file `.env`.

---

## 5. Verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `npx tsc --noEmit` | Bersih |
| `npx jest` (seluruh backend) | 6 suite lulus, 72 test, ditambah 3 test `hashNik` |
| Test baru #5 | Urutan `db:transaction` → `createEvent` → `addCategory` → `ACTIVE`; status `FAILED` saat chain gagal; retry melewati `EventAlreadyExists`/`CategoryAlreadyExist` |
| Test baru #7 | Output `bytes32`, berbeda dari `keccak256(NIK)`, berubah bila pepper berbeda, menolak pepper kosong/pendek |
| Uji Sepolia nyata | **Belum dilakukan** |

## 6. Yang belum dikerjakan

- **Tombol retry di frontend.** Endpoint `POST /api/events/:id/retry-chain` sudah ada, tetapi dashboard organizer belum punya tombol dan belum menampilkan badge `FAILED`/`PENDING`.
- **Dua request create bersamaan** masih bisa menghitung `MAX + 1` yang sama. Ini risiko lama, bukan bagian bug #5. Perbaikannya: kunci baris atau beri constraint `UNIQUE` pada `on_chain_event_id`.
- **Data uji lama** perlu di-reset (lihat 4.3).
