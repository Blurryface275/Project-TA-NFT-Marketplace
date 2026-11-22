# Daftar temuan audit kode dan status perbaikan

**Hasil audit seluruh repo (`/ponytail-audit`) dan review perbaikan temuan nomor 1**

| | |
|---|---|
| **Status** | Temuan 1 dan 2 sudah diperbaiki di frontend (belum di-commit). Temuan 3–15 belum dikerjakan. |
| **Scope** | `backend/`, `frontend/`, `contracts/` |
| **Related** | [27-backend-trust-boundary-and-internal-api-guard.md](27-backend-trust-boundary-and-internal-api-guard.md), [23-flash-sale-architecture-and-backend-security-audit.md](23-flash-sale-architecture-and-backend-security-audit.md) |
| **Catatan baris** | Nomor baris diambil dari kode sebelum format ulang Prettier di checkout utama. Cari nama fungsi bila baris sudah bergeser. |

---

## Harus diperbaiki

### 1. Siapa saja bisa menandai tiket orang lain sebagai "sudah dipakai" di gerbang
- **Lokasi:** `frontend/src/app/dashboard/verify/actions.ts:15-38`, `backend/src/tickets/dto/dual-scan-verify.dto.ts`, `backend/src/tickets/tickets.service.ts:448` (`verifyDualScanGate`)
- **Masalah:** Server action `verifyDualScanAction` tidak memeriksa session maupun role. Tanpa session, `organizerUserId` dikirim `undefined`, dan backend melewati pengecekan kepemilikan organizer. Pada mode manual (`signature: "0xmanual"`), cukup `tokenId` dan NIK untuk memicu `markUsed()` on-chain.
- **Perbaikan:**
  - Frontend: tolak bila `!session?.userId || session.role !== "ORGANIZER"`, lalu kirim `organizerUserId: Number(session.userId)`.
  - DTO: `organizerUserId` wajib (`@IsNotEmpty()`, tanpa `?`).
  - Service: hapus pembungkus `if (dto.organizerUserId !== undefined ...)` sehingga pengecekan selalu berjalan.
- **Status:** Tiga perubahan di atas sudah ditulis di checkout utama. Spec sudah diberi mock `orderManagerQuery` dan `organizerUserId` di 19 panggilan. Test penolakan non-organizer belum ditambahkan. Test belum dijalankan.

### 2. Endpoint buat event tidak memeriksa role
- **Lokasi:** `frontend/src/app/dashboard/admin/events/new/actions.ts:28-43`
- **Masalah:** Action tidak memeriksa role organizer dan meneruskan `organizersId` yang dipilih klien. Customer bisa membuat event atas nama organizer lain.
- **Perbaikan:** Periksa `session.role === "ORGANIZER"` dan ambil `organizersId` dari session, bukan dari input form.
- **Status:** Frontend selesai (`createEventAction` + hapus fallback `|| 1` dan prop `organizersId`). Backend `events.service.ts:225` masih percaya `dto.organizersId`.
- **Terkait:** action baca `fetchMyTicketsAction`, `checkOrderStatusAction`, `checkTicketStatusAction` kini wajib session; `checkResaleOrderStatusAction` duplikat dihapus. `getOrderStatus` di backend belum mencocokkan pemilik order.

### 3. Status receipt transaksi tidak diperiksa, nonce lemah
- **Lokasi:** `backend/src/tickets/tickets.service.ts:307`, `697`, `1624`, `1697`, `2022`
- **Masalah:** Hasil `waitForTransactionReceipt` dianggap sukses tanpa memeriksa `receipt.status`. Transaksi yang revert tetap dicatat berhasil di MySQL. Nonce mint `Date.now() * 1000` bisa bentrok bila dua mint terjadi di milidetik yang sama.
- **Perbaikan:** Lempar error bila `receipt.status !== 'success'`. Gunakan nonce acak 256-bit (`crypto.randomBytes(32)`).

### 4. Snap Midtrans tanpa batas waktu
- **Lokasi:** `backend/src/tickets/tickets.service.ts:1027`, `1886`
- **Masalah:** Request Snap tidak mengirim `expiry`. Pembayaran resale yang masuk terlambat setelah listing dikunci ulang diabaikan, sehingga uang pembeli masuk tanpa tiket.
- **Perbaikan:** Kirim `expiry` yang sama dengan masa kunci reservasi (misalnya 10 menit).

### 5. Pembuatan event bisa macet di tengah jalan
- **Lokasi:** `backend/src/events/events.service.ts:352`, `439`
- **Masalah:** Event dibuat di MySQL dan on-chain dalam langkah terpisah. Bila langkah on-chain gagal, baris DB tertinggal tanpa `on_chain_event_id` dan tidak bisa diulang.
- **Perbaikan:** Tandai status event (`PENDING_CHAIN`) dan sediakan jalur ulang, atau hapus baris DB saat langkah on-chain gagal.

### 6. `registerIdentity` tidak pernah dipanggil
- **Lokasi:** alur KYC backend
- **Masalah:** Hash NIK tidak pernah ditulis ke `userIdentities` on-chain, padahal verifikasi gerbang membaca nilai itu. Sesuai CLAUDE.md Alur 1 langkah 4, hash NIK wajib on-chain.
- **Perbaikan:** Panggil `registerIdentity(wallet, nikHash)` setelah KYC disetujui.

### 7. Hash NIK bisa ditebak dengan brute force
- **Lokasi:** perhitungan `keccak256(stringToBytes(nik))`
- **Masalah:** NIK hanya 16 digit dengan struktur yang bisa ditebak (kode wilayah, tanggal lahir). Hash polos bisa dibalik dengan mencoba semua kemungkinan.
- **Perbaikan:** Gunakan HMAC dengan pepper rahasia di server sebelum hash disimpan on-chain.

### 8. Pembayaran ke penjual resale dan biaya admin penjual belum ada
- **Lokasi:** `backend/src/tickets/tickets.service.ts:2030`
- **Masalah:** Setelah resale terjual, tidak ada pencatatan dana ke saldo penjual dan tidak ada potongan biaya admin penjual, padahal CLAUDE.md Alur 3 langkah 5–6 mewajibkannya.
- **Perbaikan:** Catat saldo penjual (harga dikurangi biaya admin) saat listing berstatus `SOLD`.

---

## Sebaiknya diperbaiki

### 9. Menutup popup Snap memblokir percobaan ulang
- **Lokasi:** `frontend` alur beli, sekitar baris 214
- **Masalah:** Bila pengguna menutup popup Snap, order `PENDING` tetap mengunci kuota, dan pengguna tidak bisa mencoba lagi sampai kunci kedaluwarsa.
- **Perbaikan:** Tangani callback `onClose` dengan membatalkan order atau memakai ulang token Snap yang sama.

### 10. Gambar diunggah ke Pinata sebelum validasi
- **Masalah:** File diunggah ke IPFS sebelum input event divalidasi. Input yang gagal validasi tetap meninggalkan file di Pinata.
- **Perbaikan:** Validasi DTO dulu, baru unggah.

### 11. `tokenURI` seed menunjuk ke gambar, bukan JSON metadata
- **Lokasi:** `backend/src/database/seeds/sync-onchain.ts:137`
- **Masalah:** Standar ERC-721 mengharapkan `tokenURI` berisi JSON metadata. Explorer dan wallet tidak bisa menampilkan tiket hasil seed.
- **Perbaikan:** Unggah JSON metadata (nama, venue, tanggal, `image`) dan pakai CID JSON itu.

### 12. Kode Midtrans terduplikasi
- **Lokasi:** `backend/src/tickets/tickets.service.ts:1016`, `1091`, `1136`, `1874`
- **Masalah:** Header Basic Auth, URL sandbox, dan fetch diulang di empat tempat. Perubahan harus dilakukan empat kali.
- **Perbaikan:** Satu helper privat `midtransRequest(path, body?)`.

---

## Bagus bila sempat

### 13. File `.sol` hasil flatten dan `package.json` ganda di root
- **Masalah:** Sekitar 15.700 baris kontrak flatten dan `package.json` root tidak dipakai build.
- **Perbaikan:** Hapus, atau pindahkan ke `scratch/`.

### 14. QR code dibuat oleh layanan pihak ketiga
- **Masalah:** QR dibuat oleh `api.qrserver.com`, sehingga isi QR tiket dikirim ke server luar.
- **Perbaikan:** Buat QR di sisi klien dengan pustaka QR lokal.

### 15. Map `failedResaleOrders` terus membesar
- **Masalah:** Entri tidak pernah dihapus, jadi memori proses terus bertambah. Data juga hilang saat server restart.
- **Perbaikan:** Simpan di MySQL, atau hapus entri setelah status dibaca.

---

## Temuan review perbaikan nomor 1

| Lokasi | Tingkat | Temuan | Status |
|---|---|---|---|
| `backend/src/tickets/tickets.service.spec.ts` (describe `verifyDualScanGate`) | bug | Mock `manager.query: jest.fn()` mengembalikan `undefined`, sehingga semua test dual-scan sukses akan gagal dengan `ForbiddenException`. | Sudah diganti `orderManagerQuery` |
| `tickets.service.spec.ts` | risiko | Belum ada test yang membuktikan non-organizer ditolak. | Belum ditambahkan |
| `frontend/src/app/dashboard/verify/actions.ts` | nit | Dua baris kosong berurutan dan `if(` tanpa spasi. | Belum |
| `backend/src/tickets/tickets.service.ts` | nit | Baris kosong antara komentar isolasi organizer dan `const organizerRows`. | Belum |
| `frontend/src/middleware.ts:27` | nit | Masih `role?.toString().toUpperCase()`. Samakan dengan perbandingan langsung `=== "ORGANIZER"`. | Belum |
| Checkout utama | pertanyaan | Diff mencampur perbaikan nomor 1 dengan fitur `seatNumber` dan format ulang Prettier. Commit terpisah. | Belum |
