# Sidang 05 — Pembelian Tiket

## Pertanyaan

1. Apa saja yang dicek backend sebelum order dibuat, dan urutannya?
2. Status order berubah dari apa ke apa?
3. Kuota dikurangi kapan: saat order dibuat atau saat bayar sukses? Kenapa?

Kode: `createSnapTransaction` di [tickets.service.ts:1014](../backend/src/tickets/tickets.service.ts).

---

## 1. Urutan cek

| # | Cek | Gagal kalau |
|---|---|---|
| 1 | `quantity` maksimal 1 | minta lebih dari 1 |
| 2 | Turnstile `siteverify` ke Cloudflare | token kosong atau ditolak |
| 3 | `chainStatus === ACTIVE` | event belum aktif on-chain |
| 4 | **Flash sale:** sekarang ≥ `saleStartTime` | penjualan belum dibuka |
| 5 | Kategori tiket ada | ID kategori salah |
| 6 | Hitung total = harga + biaya admin (Rp5.000 + 2,5%) | — |
| 7 | **Transaksi DB:** kunci baris customer, lalu baris kategori | — |
| 8 | **1 dompet = 1 tiket per event**, dicek di `ticket_cache`, `orders`, `resale_listings` | sudah punya tiket / order aktif |
| 9 | **Sisa kuota** | kuota habis |
| 10 | Simpan order `PENDING`, commit, minta token Snap | Snap gagal → order `FAILED` |

Catatan nomor 3: yang dibaca adalah kolom `chain_status` di **MySQL**, bukan langsung ke kontrak.

> "Status yang dibaca adalah catatan MySQL setelah transaksi on-chain sukses. Penjaga terakhirnya tetap kontrak: `mintTicket` akan revert kalau event tidak aktif atau `maxPerWallet` terlewati."

## 2. Status order

```
PENDING ──bayar sukses (webhook)──> MINTING ──mint sukses──> PAID
   │                                    └──mint gagal──> REFUNDED (atau FAILED kalau refund gagal)
   ├──bayar gagal / kedaluwarsa──> CANCELLED / FAILED
   └──Snap gagal dibuat──> FAILED
```

`MINTING` berarti "uang sudah masuk, NFT sedang dicetak". Status ini yang mencegah webhook ganda mencetak tiket dua kali (lihat Sidang 06).

## 3. Kuota direservasi saat order dibuat

Kuota **tidak** dikurangi dari kolom. Mekanismenya:

- Baris kategori dikunci dengan `pessimistic_write` (di SQL: `SELECT ... FOR UPDATE`). Dua pembeli antre, tidak membaca bersamaan.
- Sisa kuota dihitung: `quota − (PAID + MINTING + PENDING yang umurnya < 10 menit)`.
- Order `PENDING` yang lewat 10 menit otomatis tidak dihitung lagi, jadi kuota lepas sendiri tanpa job pembersih.
- Snap juga diberi batas 10 menit, sama dengan masa reservasi.

> "Kuota direservasi saat order dibuat, di dalam transaksi database yang mengunci baris kategori. Reservasi berlaku 10 menit, sama dengan batas waktu Snap, jadi kalau pembeli tidak membayar, kuotanya kembali tersedia."

Alasan tidak menunggu bayar sukses: kalau kuota baru dikurangi saat bayar, 100 orang bisa membayar untuk 10 kursi terakhir, lalu 90 harus di-refund.

---

## Pertanyaan susulan yang mungkin

- **"Kenapa kunci baris customer dulu, baru kategori? Kalau dibalik?"**
  Bisa deadlock. Semua transaksi wajib mengunci dengan urutan yang sama.
- **"Alamat dompet pembeli diambil dari `dto.walletAddress` di body request. Siapa yang menjamin itu dompet pengguna yang login?"**
