# Sidang 07 — Resale

## Pertanyaan

1. Saat penjual klik "Jual", apa yang terjadi di MySQL dan di blockchain, dan urutannya?
2. Kalau penjual mengutak-atik request dan mengirim harga lebih tinggi, di titik mana ditolak?
3. Saat pembeli sudah bayar, siapa yang mengirim transaksi pemindahan, dan kenapa penjual tidak bisa memindahkan tiket sendiri di luar platform?

Kode: `listTicketForResale` di [tickets.service.ts:1843](../backend/src/tickets/tickets.service.ts), [MarketplaceContract.sol](../contracts/src/MarketplaceContract.sol), `_update` di [TicketContract.sol:369](../contracts/src/TicketContract.sol).

---

## 1. Urutan listing

1. `withTicketLock(tokenId)`: dua request jual untuk tiket yang sama tidak bisa jalan bersamaan.
2. Baca data tiket **on-chain** (`getTicket`).
3. Pemilik on-chain = penjual yang meminta.
4. Tiket belum `used`.
5. Belum ada listing aktif untuk tiket ini di MySQL (`PENDING`, `ACTIVE`, `LOCKED`, `CANCELLING`, `TRANSFERRING`).
6. Pastikan baris `ticket_cache` ada (karena `resale_listings` punya FK ke sana).
7. **MySQL dulu:** simpan listing `PENDING`, `lockedPrice = originalPrice` on-chain.
8. Wallet admin mengirim `listTicket(tokenId, seller)` ke `MarketplaceContract`, tunggu receipt.
9. Sukses → `ACTIVE` + notifikasi. Gagal → `FAILED`, penjual boleh coba lagi.

Kontrak mengecek ulang: pemilik, `used`, dan event belum lewat ([MarketplaceContract.sol:64-72](../contracts/src/MarketplaceContract.sol)). Jadi ada **dua lapis**: backend untuk respons cepat dan pesan error jelas, kontrak sebagai penjaga terakhir.

**Bug yang perlu diketahui:** kalau `ticket_cache` kosong, kode mengambil **order `PAID` terbaru milik siapa saja** ([tickets.service.ts:1887](../backend/src/tickets/tickets.service.ts)), bukan order asal tiket itu. `ordersId` bisa tersambung ke order orang lain.

## 2. Price-lock: tidak ada pintu untuk harga

Bukan "ditolak", tapi **tidak ada input harga sama sekali**:
- Endpoint jual hanya menerima `tokenId` dan `sellerWallet`.
- `lockedPrice` diambil dari `originalPrice` on-chain.
- `listTicket(tokenId, seller)` di kontrak juga tidak punya parameter harga. Harga diisi `info.originalPrice` di dalam kontrak ([MarketplaceContract.sol:77](../contracts/src/MarketplaceContract.sol)).

> "Price-lock tidak bergantung pada validasi input, karena memang tidak ada input harga, baik di API maupun di kontrak. Harga selalu dibaca dari `originalPrice` yang dikunci saat minting."

Celah tanpa pintu lebih aman daripada celah yang dijaga.

## 3. Siapa yang memindahkan NFT

**EIP-712 tidak dipakai di resale.** EIP-712 untuk izin **minting** (`mintTicket`, tanda tangan `systemSigner`).

Penjaga resale ada dua lapis:

| Lapis | Aturan | Lokasi |
|---|---|---|
| Kontrak tiket | Transfer selain mint/burn wajib dari `marketplaceAddress`, selain itu `TransferNotAllowed` | `_update`, [TicketContract.sol:378](../contracts/src/TicketContract.sol) |
| Kontrak marketplace | `executeResale` hanya boleh dipanggil `relayer` (wallet admin) | `onlyRelayer`, [MarketplaceContract.sol:43](../contracts/src/MarketplaceContract.sol) |

Rantainya: **wallet admin → `MarketplaceContract.executeResale` → `TicketContract` memindahkan NFT.**

Kalau penjual memanggil `transferFrom` langsung ke pembeli, `_update` melihat pengirimnya bukan marketplace → revert.

Bonus: `_update` juga mengecek `maxPerWallet` untuk pembeli resale ([TicketContract.sol:385](../contracts/src/TicketContract.sol)). Calo tidak bisa mengumpulkan tiket lewat jalur resale.

---

## Pertanyaan susulan yang mungkin

- **"Kalau wallet admin dibobol, penyerang bisa memindahkan tiket siapa pun lewat `executeResale`?"**
  Ya, itu konsekuensi desain gasless dengan satu relayer. Mitigasinya: kunci admin dipisah dari `systemSigner`, dan `setRelayer` hanya bisa dipanggil owner kontrak.
