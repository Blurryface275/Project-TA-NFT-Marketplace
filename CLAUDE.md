# CLAUDE.md — Konteks dan Aturan Proyek TA Tiket NFT

> **Buat asisten (Claude Code / Antigravity):** baca file ini dulu sebelum ngasih panduan, rencana, atau review kode. File ini ingatan utama proyek dan harus selalu sejalan sama dokumen resmi di `dokumen/`.
>
> **Patokan proyek (urut dari yang paling kuat):**
> 1. `dokumen/Proposal TA_160423176.pdf` (revisi final, 20 Agustus 2026)
> 2. `dokumen/TA_Benedictus Leonardo Edward Stephen Sugianto_160423176.pdf` (Laporan Bab 1–3)
> 3. `README.md` (status fitur dan cara jalanin)
>
> Jangan ngusulin arsitektur atau alur lain yang nyimpang dari dokumen di atas tanpa persetujuan Edward.

---

## 0. Isi file ini

| Bagian | Topik | Kapan dibaca |
|---|---|---|
| 1 | Identitas proyek | Sekali di awal sesi |
| 2 | Istilah | Sebelum baca spesifikasi teknis |
| 3 | Batasan ruang lingkup (Proposal poin 1–11) | Wajib, sebelum ngerancang fitur |
| 4 | Arsitektur dan alur proses | Wajib, tiap ngerjain alur atau kode |
| 5 | Data on-chain vs off-chain | Sebelum nyentuh skema DB atau kontrak |
| 6 | Teknologi dan versi | Sebelum ngasih contoh sintaks |
| 7 | Kondisi kode sekarang | Sebelum mulai kerja |
| 8 | Batas peran asisten | **Wajib ditaati tiap interaksi teknis** |
| 9 | Aturan teknis dan jebakan | Sebelum ngerjain kontrak / integrasi |
| 10 | Rencana kerja | Rujukan tugas harian |
| 11 | Larangan buat asisten | Sebelum ngasih saran apa pun |

Penjelasan santai tiap bagian sistem ada di `docs/` (mulai dari `docs/README.md`). Daftar tugas ada di `TASKS.md`. Catatan lama (`explanation/`, `plans/`, `docs/arsip/`, log keputusan September) udah dipindah ke `unused-files/` yang ga ikut git.

---

## 1. Identitas Proyek

- **Judul:** Pembuatan Sistem Jual Beli Tiket Event Berbasis Non-Fungible Token
- **Penulis:** Benedictus Leonardo Edward Stephen Sugianto (NRP 160423176)
- **Prodi:** Teknik Informatika, Network & Cyber Security, Fakultas Teknik, Universitas Surabaya (2026)
- **Pembimbing:** Maya Hilda Lestari Louk dan Dr. Daniel Soesanto
- **Rumusan masalah:** *Bagaimana meningkatkan keamanan proses dalam sistem jual beli tiket event bagi pengguna umum agar terhindar dari praktik pemalsuan tiket serta manipulasi harga di pasar sekunder?*
- **Tujuan:** *Membuat sistem jual beli tiket event berbasis Non-Fungible Token yang aman dari pemalsuan tiket dan manipulasi harga di pasar sekunder.*
- **Jadwal awal:** LSTA 10 November, sidang mulai 17 November 2026.
- **Waktu kerja:** 4–5 jam per hari kerja (sambil magang), lebih longgar di akhir pekan. Konsultasi pembimbing tiap Senin 09.00 WIB.

---

## 2. Istilah

### Blockchain dan kriptografi
- **Blockchain:** buku catatan terdistribusi yang ga bisa diubah sepihak.
- **Sepolia Testnet:** jaringan latihan Ethereum. Semua transaksi pakai ETH mainan.
- **Smart contract:** program di EVM yang ngejalanin aturan tiket otomatis.
- **NFT / ERC-721:** token unik. **1 NFT = 1 tiket.**
- **ERC-4337 (Account Abstraction):** standar dompet berupa kontrak. Di sini dipakai buat **ngitung alamat dompet** pengguna dari passkey (ZeroDev, Kernel v3). Kontrak dompetnya ga pernah di-deploy karena pengguna ga ngirim transaksi sendiri.
- **Wallet Admin:** EOA milik sistem (`ADMIN_PRIVATE_KEY`) yang ngirim **semua** transaksi on-chain dan bayar gasnya. Gas dibiayai dari biaya admin yang dibayar pembeli pakai rupiah. Jadi pengguna ga butuh kripto (*gasless*), tanpa Paymaster ERC-4337.
- **EIP-712:** format tanda tangan data terstruktur. Dipakai buat izin cetak tiket dari backend, aman dari *replay*.
- **ECDSA (secp256k1):** algoritma tanda tangan Ethereum. Dipakai kontrak buat ngecek izin cetak dari `systemSigner`.
- **Passkey (WebAuthn / FIDO2):** kunci P-256 (secp256r1) di Secure Enclave / TPM perangkat. Dipakai buat nentuin alamat dompet dan nandatanganin QR tiket.
- **CREATE2:** opcode yang dipakai ZeroDev buat ngitung alamat smart account secara pasti dari kunci publik passkey, sebelum dompetnya ada.
- **IPFS & Pinata:** penyimpanan file tersebar + layanan *pinning*. Isinya gambar tiket dan metadata JSON (nama event, venue, tanggal, kategori).
- **HMAC-SHA256 + pepper:** cara nge-hash NIK. Pepper rahasia (`NIK_HASH_PEPPER`) bikin hash ga bisa ditebak lewat coba-coba 16 digit.

### Istilah sistem
- **`originalPrice`:** harga beli awal, dikunci permanen waktu cetak. Patokan mutlak harga resale.
- **Allowlist-Restricted Transfer:** NFT cuma boleh pindah lewat `MarketplaceContract` (dijaga di `_update`). Jual P2P di luar platform ga mungkin.
- **Resale Price-Lock:** harga resale wajib sama persis dengan `originalPrice`. Calo ga dapet untung.
- **`markUsed`:** fungsi buat nandain tiket terpakai di gerbang (`used = true`), biar ga bisa masuk dua kali.
- **`userIdentities`:** mapping alamat dompet → hash NIK di kontrak, biar satu identitas ga bisa punya banyak akun anonim.
- **Flash Sale (war tiket):** penjualan yang baru kebuka di `saleStartTime`, dengan halaman hitung mundur di `/dashboard/flash-sale`, dijaga Turnstile dan `maxPerWallet` (Bab 3 subbab 3.4). **Ga ada antrean / ruang tunggu**, cuma gerbang waktu + hitung mundur.

---

## 3. Batasan Ruang Lingkup (Proposal Bab 1, hlm. 5–7)

1. **Aplikasi web** responsif, bisa dibuka di browser desktop dan HP.
2. **Kategori event terbatas:** konser musik, pertandingan olahraga, festival musik, *stand-up comedy*, pameran berbayar, dan seminar/konferensi berbayar berkapasitas terbatas.
3. **Jaringan uji:** Sepolia Testnet.
4. **Pembayaran simulasi:** Midtrans sandbox, tanpa uang nyata.
5. **Tanpa tiket pihak ketiga dan tanpa denah kursi interaktif.**
6. **Cloudflare Turnstile** di proses pembelian buat nyaring bot.
7. **Verifikasi identitas lewat email dan KTP** sebagai penanda unik tiap orang.
8. **Data on-chain:** hash NIK, kepemilikan NFT (`tokenId`, `ownerOf`), `originalPrice`, status `used`, jumlah beli per dompet per event (terhadap `maxPerWallet`), serta kuota dan status listing di pasar sekunder.
9. **Metadata off-chain (IPFS Pinata):** nama event, tanggal dan jam, venue, kategori tiket, nama penyelenggara, gambar tiket.
10. **Data operasional off-chain (MySQL):** pengguna, penyelenggara, admin, event, kategori tiket, verifikasi KYC, kredensial passkey, cache tiket, riwayat pesanan, listing resale, dan notifikasi.
11. **Pengujian terbatas:** uji fungsional 3 alur utama; uji keamanan (bukti kepemilikan, transfer di luar platform, bypass price-lock); gas per fungsi; waktu konfirmasi minting; kuesioner SUS.

---

## 4. Arsitektur dan Alur Proses

Tiga komponen:

1. **Frontend (Next.js):** halaman web, passkey WebAuthn, widget Turnstile, popup Midtrans Snap, hitung alamat dompet (ZeroDev + viem), QR tiket, scanner gerbang.
2. **Backend (NestJS):** logika bisnis, TypeORM ke MySQL, wallet admin kirim transaksi (viem + Alchemy), tanda tangan EIP-712, cek Turnstile, webhook Midtrans yang idempoten, upload Pinata. Semua endpoint dijaga `InternalApiGuard` (`x-internal-key`), kecuali webhook Midtrans.
3. **Dua kontrak di Sepolia:**
   - `TicketContract.sol`: ERC-721, kunci `originalPrice`, `maxPerWallet`, `userIdentities`, izin cetak EIP-712, transfer allowlist, `markUsed`.
   - `MarketplaceContract.sol`: listing resale dengan harga dari `originalPrice`, dipicu backend setelah bayar Midtrans, mindahin NFT lewat jalur allowlist.

```
+-----------------------------------------------------------------------------------+
|                                 FRONTEND (Next.js)                                |
|  - Katalog event & detail kategori     - Daftar (email + NIK) / Login            |
|  - Aktivasi dompet passkey             - Turnstile + Midtrans Snap               |
|  - Tiket saya & QR dinamis             - Resale resmi, scanner gerbang           |
+------------------------------------------+----------------------------------------+
                                           | REST + x-internal-key
                                           v
+-----------------------------------------------------------------------------------+
|                                 BACKEND (NestJS)                                  |
|  - Auth, OTP email, passkey            - Turnstile siteverify                     |
|  - Hash NIK (HMAC-SHA256)              - Webhook Midtrans (idempoten) + refund    |
|  - Tanda tangan EIP-712                - Upload Pinata IPFS                       |
|  - Wallet admin kirim transaksi        - TypeORM                                  |
+---------------------+--------------------+--------------------+-------------------+
                      |                    |                    |
                      v                    v                    v
+-----------------------+ +--------------------+ +----------------------------------+
|      MySQL            | |  Sepolia Testnet   | |            IPFS (Pinata)         |
| - users, customers    | |  (gas: wallet      | | - gambar tiket                   |
| - organizers          | |   admin)           | | - metadata JSON                  |
| - passkey_credentials | | 1. TicketContract  | +----------------------------------+
| - events, categories  | | 2. Marketplace-    |
| - orders, resale,     | |    Contract        |
|   ticket_cache        | +--------------------+
+-----------------------+
```

### Alur resmi (Gambar 1 Proposal hlm. 12, penjelasan hlm. 13–14)

```
                                  [ Mulai ]
                                      |
                           /---------------------\
                          <   Sudah punya akun?   >
                           \---------------------/
                   Tidak   /                     \  Ya
                          v                       v
               [ 1. Registrasi ]              [ 2. Login ]
               (Email, Passkey, KYC)              |
                          \                       /
                           -----> [ Menu Utama ] <
                                        |
                            /-----------------------\
                           <   Ingin melakukan apa?  >
                            \-----------------------/
             Beli Tiket     /                       \  Jual Tiket
                          v                           v
              [ Beli Tiket Reguler ]        [ Jual Tiket (Resale) ]
                          |                           |
              [ Pembayaran Midtrans ]       [ Kunci Harga NFT ]
                          |                 (harga = originalPrice)
                /-------------------\                 |
               < Pembayaran berhasil?>      /-------------------\
                \-------------------/      <      Terjual?       >
            Ya   /                 \ Tidak  \-------------------/
                v                   v   Ya   /                 \ Tidak
         [ Minting NFT ]      [ Pembelian ] v                   v
         (ke wallet pembeli,    dibatalkan  [ NFT Ditransfer ]  [ NFT tetap di ]
          metadata di IPFS)         |       (ke wallet pembeli)  dompet penjual
                +--------->---------+               +--------->---------+
                                    v                           v
                       [ Kirim Notifikasi Pengguna ] <----------+
                                    |
                               [ Selesai ]
```

#### 1. Registrasi dan autentikasi
1. Pengguna isi nama, email, password, dan NIK 16 digit. Backend nge-hash NIK (HMAC-SHA256 + pepper, `bytes32`), nolak kalau hash-nya udah dipakai, dan **cuma nyimpen hash** di MySQL. NIK asli langsung dibuang, foto KTP ga pernah diminta (*data minimization*, UU PDP No. 27/2022).
2. Kode OTP dikirim ke email, pengguna verifikasi.
3. Aktivasi dompet: pengguna bikin passkey (WebAuthn). ZeroDev ngitung alamat smart account pakai `CREATE2` dari kunci publik passkey. Backend nyimpen passkey + alamat, lalu wallet admin manggil `registerIdentity(alamat, hashNIK)`.
4. Login berikutnya cukup email + password.

> *Catatan kode:* aktivasi dompet sekarang muncul waktu pengguna mau beli tiket pertama kali, bukan di halaman daftar.

#### 2. Pembelian tiket reguler
1. Pengguna pilih event dan kategori.
2. Selesaiin Turnstile.
3. Backend cek token Turnstile, event aktif on-chain, flash sale, `maxPerWallet`, kuota, lalu bikin order `pending` dan tagihan Snap (10 menit). Total = harga + biaya admin (Rp5.000 + 2,5%).
4. **Gasless:** gas ditanggung wallet admin, dibiayai biaya admin.
5. Hasil:
   - **Bayar berhasil:** webhook Midtrans dicek (SHA-512) → order `minting` → backend bikin tanda tangan EIP-712 → wallet admin manggil `mintTicket` ke alamat dompet pembeli → kontrak ngunci `originalPrice` dan nambah `walletPurchases` → order `paid`, tiket masuk `ticket_cache`. Kalau cetak gagal, dana di-refund otomatis (`refunded`).
   - **Bayar gagal / kedaluwarsa:** order dibatalkan dan kuota dilepas.

#### 3. Resale (pasar sekunder)
1. Pengguna pilih tiket aktif di "Tiket Saya".
2. **Price-lock:** harga otomatis = `originalPrice`, ga bisa diubah sepeser pun.
3. **Allowlist:** tiket di-list lewat `MarketplaceContract` (`listTicket`). Transfer di luar marketplace ditolak kontrak.
4. Pembeli kedua bayar lewat Midtrans sandbox, bukan transfer kripto.
5. **Biaya admin:** penjual dan pembeli sama-sama kena biaya admin (Rp5.000 + 2,5%). Biaya ini yang ngebiayain gas wallet admin.
6. Hasil:
   - **Terjual:** wallet admin manggil `executeResale` → NFT pindah ke pembeli → dana bersih penjual (harga − biaya admin) dicatat → penjual dikabarin.
   - **Ga terjual / batal:** `cancelListing`, tiket tetap di dompet penjual.

> *Catatan kode:* dana penjual cuma dicatat (`seller_proceeds`) dan ditampilin lewat popup. Ga ada pencairan uang nyata karena sandbox.

#### 4. Alur pendukung — cek tiket di gerbang
1. Pengunjung nunjukin QR dinamis di "Tiket Saya" (ganti tiap 60 detik, ditandatangani passkey).
2. Organizer scan QR, lalu scan / ketik NIK dari KTP fisik.
3. Backend ngitung HMAC NIK itu dan nyocokin sama `userIdentities[ownerOf(tokenId)]` di kontrak, plus ngecek tanda tangan QR, kepemilikan event, dan status `used`.
4. **Cocok:** tiket ditandai terpakai di MySQL, lalu wallet admin manggil `markUsed(tokenId)`. Scan ulang otomatis ditolak.
   **Ga cocok:** ditolak masuk.

---

## 5. Data On-Chain vs Off-Chain

| Data | Lokasi | Keterangan |
|---|---|---|
| Hash NIK | On-chain (`TicketContract`) | `mapping(address => bytes32) userIdentities` |
| Kepemilikan tiket | On-chain | ERC-721 `ownerOf` |
| `originalPrice` | On-chain | Di struct `TicketInfo`, dikunci waktu cetak |
| Status `used` | On-chain | Di struct `TicketInfo`, diubah `markUsed` |
| Batas per dompet | On-chain | `walletPurchases[eventId][wallet] <= maxPerWallet`, termasuk tiket hasil resale |
| Listing resale | On-chain (`MarketplaceContract`) | `listings[tokenId]`: penjual, harga, aktif |
| Metadata tiket | IPFS (Pinata) | JSON event + gambar, dirujuk lewat URI event |
| Akun | MySQL | `users`: email, hash password, status verifikasi email |
| Profil pembeli | MySQL | `customers`: alamat dompet, `identity_status` |
| Data KYC | MySQL | `kyc_records`: nama, hash NIK, `verified_at` (tanpa foto KTP) |
| Pemulihan passkey | MySQL | `account_recovery_requests`: diajukan pengguna, diputus admin |
| Passkey | MySQL | `passkey_credentials`: `credential_id`, `public_key_x`, `public_key_y`, counter |
| Organizer | MySQL | `organizers`: nama, status |
| Event dan kategori | MySQL | `events` (+ `chain_status`, `metadata_uri`, `sale_start_time`), `ticket_categories` |
| Order dan resale | MySQL | `orders`, `resale_listings`, `ticket_cache` |

NIK asli dan foto KTP **ga disimpan di mana pun**.

---

## 6. Teknologi dan Versi

| Lapisan | Pakai apa | Dokumentasi |
|---|---|---|
| Blockchain | Ethereum Sepolia, ERC-721, EIP-712 | https://eips.ethereum.org |
| Kontrak | Solidity `0.8.36`, EVM `prague` (di `foundry.toml`) | https://docs.soliditylang.org |
| Toolchain kontrak | Foundry `1.7.1` di `~/.foundry/bin` | https://book.getfoundry.sh |
| Library kontrak | OpenZeppelin Contracts `v5.7.0` | https://docs.openzeppelin.com |
| Alamat dompet | ZeroDev SDK `v5.5.x` (`@zerodev/sdk`, `@zerodev/passkey-validator`), Kernel v3, EntryPoint v0.7 | https://docs.zerodev.app |
| RPC | Alchemy Sepolia | https://docs.alchemy.com |
| Backend | Node.js >= 20 + NestJS `v12.x` | https://docs.nestjs.com |
| Database | MySQL + TypeORM `v1.1.x` (`DataSource`) + `mysql2` | https://typeorm.io |
| Pembayaran | `midtrans-client 1.4.x` (Snap sandbox) | https://docs.midtrans.com |
| Anti-bot | Cloudflare Turnstile (widget + `/siteverify`) | https://developers.cloudflare.com/turnstile |
| IPFS | Pinata SDK `pinata` `2.5.x` | https://docs.pinata.cloud |
| Frontend | Next.js `16.3.x` (App Router) + TypeScript | https://nextjs.org/docs |
| Web3 client | viem `v2.x` | https://viem.sh |

---

## 7. Kondisi Kode (30 November 2026)

- **`TicketContract.sol`** — ✅ selesai: event, kategori, `setSalesOpen`, `setSaleStartTime`, `registerIdentity`, `mintTicket` dengan EIP-712 + nonce, kunci `originalPrice`, `maxPerWallet`, override `_update` (allowlist), `isApprovedForAll` buat marketplace, `markUsed`. 33 test Foundry.
- **`MarketplaceContract.sol`** — ✅ selesai: `listTicket`, `cancelListing`, `executeResale`, cuma bisa dipanggil relayer (wallet admin). 11 test Foundry.
- **Deploy** — ✅ aktif di Sepolia. Alamat di `docs/kerja/alamat-kontrak.md`.
- **Backend** — ✅ auth + OTP, hash NIK HMAC, aktivasi dompet + `registerIdentity`, bikin event (MySQL → Pinata → on-chain, ada `retry-chain`), beli tiket (Turnstile, flash sale, `maxPerWallet`, Snap, webhook, mint, refund), resale, cek gerbang, verifikasi organizer oleh admin (role `ADMIN`, cuma organizer `ACTIVE` yang boleh bikin event), email Mailtrap untuk keputusan organizer dan nota pembelian, notifikasi pengguna tersimpan di tabel `notifications`. Semua transaksi on-chain udah MySQL-dulu.
- **Frontend** — ✅ semua halaman alur utama, UI bahasa Indonesia, banner beranda, scanner gerbang (kamera + manual), form "Jadi organizer", panel admin `/admin` (sidebar kiri), lonceng notifikasi + halaman `/dashboard/notifications`.
- **Belum:** tombol retry event gagal di UI, backend percaya `organizersId` dari request, `getOrderStatus` belum cek pemilik, refund order reguler yang telat bayar, QR masih digambar `api.qrserver.com`, test `markUsed` dan `QuotaExceeded`. Detail di `TASKS.md`.

---

## 8. BATAS PERAN: Asisten Jelasin, Edward Nulis Kode

**Dijaga tanpa kompromi demi integritas sidang:**
1. **Edward nulis kode proyeknya sendiri.** Dia harus paham tiap baris biar bisa jawab penguji dengan lancar.
2. **Tugas asisten:**
   - Jelasin konsep arsitektur, pola desain, dan alur logika.
   - Kasih *function signature*, tipe parameter, dan nilai kembalian, tanpa blok kode utuh yang tinggal salin.
   - Tunjukin celah keamanan (*reentrancy*, *front-running*, *replay*), jebakan library, dan kasus batas.
   - Review kode Edward dan nilai apakah udah sesuai dokumen TA.
   - Bantu *debugging* dengan nunjukin akar masalah dan cara nganalisisnya.
   - Potongan kode maksimal 1–3 baris, cuma buat sintaks library versi baru yang susah dicari dokumentasinya.
3. **Pengecualian:** kalau Edward secara eksplisit minta asisten yang nulis kode untuk satu permintaan (misalnya "tambahin aja sendiri", "perbaiki pakai ponytail"), asisten boleh nulis kode untuk permintaan itu aja. Kalau Edward nulis sendiri, dia suka format *before → after*.

---

## 9. Aturan Teknis dan Jebakan

0. **Aturan dosen — MySQL dulu, baru blockchain.** Tiap proses yang nyentuh blockchain: tulis baris dengan status pending di MySQL → kirim transaksi → cek `receipt.status` → set status final (sukses / `FAILED`) atau rollback (misalnya refund). Jangan pernah usulin urutan blockchain dulu.

1. **Jebakan hook transfer OpenZeppelin v5.**
   `_beforeTokenTransfer` dan `_afterTokenTransfer` udah dihapus di OZ v5. Semua cegatan transfer ada di satu fungsi:
   ```solidity
   function _update(address to, uint256 tokenId, address auth) internal virtual override returns (address)
   ```
   - `from == address(0)`: **minting**, boleh.
   - `to == address(0)`: **burning**, boleh.
   - Selain itu: **cuma boleh kalau `msg.sender == marketplaceAddress`**. Transfer langsung P2P wajib `revert`.

2. **Jebakan tanda tangan smart account (ERC-1271 vs ECDSA).**
   Kalau suatu saat perlu ngecek tanda tangan dompet pengguna di kontrak, jangan pakai `ecrecover` polos. Pakai `SignatureChecker.isValidSignatureNow` (ERC-1271).
   Buat izin cetak dari `systemSigner` (EOA backend), `ECDSA.recover` biasa udah benar.

3. **Jebakan EIP-712 / MessageHashUtils di OZ v5.**
   Helper tanda tangan pindah dari `ECDSA` ke `MessageHashUtils`. Pola verifikasinya:
   - Bikin digest: `bytes32 digest = _hashTypedDataV4(structHash);`
   - Pulihkan signer: `address signer = ECDSA.recover(digest, signature);`
   - Pastiin `signer == systemSigner` dan nonce belum dipakai (`usedNonces[nonce] == false`).

---

## 10. Rencana Kerja (6 Tahap Metodologi)

- **Tahap 1 — Persiapan:** ✅ selesai.
- **Tahap 2 — Analisis** (wawancara war tiket, kuesioner 30 responden, sistem sejenis): ✅ selesai, ada di Bab 2–3.
- **Tahap 3 — Desain** (2 kontrak, skema MySQL, 3 alur utama, antarmuka): 🚧 diagram selesai (`design/`), naskah Bab 4 lagi ditulis.
- **Tahap 4 — Implementasi:** ✅ kontrak, deploy, backend, dan frontend alur utama udah jalan. Sisa perbaikan di `TASKS.md`.
- **Tahap 5 — Uji coba dan evaluasi (Bab 6):** ❌ belum.
  1. Fungsional: 3 alur utama + cek di gerbang.
  2. Keamanan: transfer langsung P2P gagal, bypass price-lock gagal, bukti kepemilikan on-chain.
  3. Kinerja: gas per fungsi, waktu konfirmasi minting.
  4. Usability: uji ke pengguna umum + kuesioner SUS.
- **Tahap 6 — Laporan akhir:** Bab 4–7.

---

## 11. Larangan Buat Asisten

1. **DILARANG** bilang Proposal TA udah basi atau ga sesuai. `Proposal TA_160423176.pdf` dan Laporan TA adalah acuan mutlak.
2. **DILARANG** masukin lagi konsep yang ga ada di dokumen acuan (misalnya *Soulbound Token*, *Commit-Reveal*, *Chainlink VRF*, Paymaster, pemulihan akun pakai seed phrase). *Flash sale* (war tiket) **termasuk** fitur resmi (Bab 3 subbab 3.4).
3. **DILARANG** nulis kode utuh buat Edward, kecuali dia minta secara eksplisit (lihat Bagian 8).
4. **DILARANG** ngubah harga resale. Harga resale **wajib sama persis dengan `originalPrice`**.
5. **DILARANG** ngebolehin transfer tiket bebas antar dompet di luar `MarketplaceContract`.
6. **DILARANG** ngebebanin gas ke pengguna. Gas ditanggung wallet admin.
