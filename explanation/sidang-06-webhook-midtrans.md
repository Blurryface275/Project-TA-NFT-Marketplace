# Sidang 06 — Webhook Midtrans

Webhook adalah Midtrans "menelepon" backend untuk bilang "order X sudah dibayar". Endpoint-nya terbuka ke internet, jadi ada tiga risiko: telepon palsu, telepon dobel, dan uang masuk tapi tiket gagal dibuat.

## Pertanyaan

1. Endpoint webhook tidak dijaga `x-internal-key`. Bagaimana tahu request benar dari Midtrans?
2. Midtrans bisa mengirim notifikasi yang sama berkali-kali. Bagaimana mencegah tiket dicetak dua kali?
3. Uang sudah masuk, tapi mint gagal. Apa yang terjadi pada order dan uang pembeli?

Kode: `handleMidtransWebhook` di [tickets.service.ts:1677](../backend/src/tickets/tickets.service.ts), `processPaidOrder` di [:1433](../backend/src/tickets/tickets.service.ts).

---

## 1. Telepon palsu: signature SHA-512

Midtrans dan backend sama-sama tahu satu rahasia: `MIDTRANS_SERVER_KEY`. Penyerang tidak tahu.

Midtrans mengirim `signature_key`:

```
SHA-512( order_id + status_code + gross_amount + SERVER_KEY )
```

Backend menghitung ulang rumus yang sama ([tickets.service.ts:1696](../backend/src/tickets/tickets.service.ts)). Beda → request ditolak.

**Server key tidak pernah dikirim.** Yang dikirim hanya hasil hash-nya. Kalau server key ikut dikirim, siapa pun yang menyadap bisa membuat signature palsu.

Kenapa tidak bisa dipalsukan:
- Penyerang bisa mengarang `order_id`, `status_code`, `gross_amount`.
- Tanpa server key, dia tidak bisa menghitung signature yang cocok.
- Ubah satu angka saja (misalnya jumlah bayar) → signature tidak cocok.

Analogi: surat bank dengan stempel khusus. Isinya bisa ditiru, stempelnya tidak.

> "Midtrans mengirim `signature_key`, yaitu hash SHA-512 dari order_id, status_code, gross_amount, dan server key. Server key tidak ikut dikirim. Backend menyimpan server key yang sama, menghitung ulang hash-nya, dan menolak request kalau hasilnya berbeda."

## 2. Telepon dobel: idempotensi lewat update bersyarat

*Idempoten*: diproses berkali-kali, hasilnya sama seperti sekali.

```sql
UPDATE orders SET status = 'MINTING' WHERE id = ? AND status = 'PENDING'
```

([tickets.service.ts:1453](../backend/src/tickets/tickets.service.ts))

- Webhook pertama: status masih `PENDING` → 1 baris berubah → lanjut mint.
- Webhook kedua: status sudah `MINTING` → 0 baris berubah → berhenti, `already_processed`.

Database jadi wasit. Dua webhook di milidetik yang sama pun, MySQL hanya mengizinkan satu yang berhasil mengubah baris.

Analogi: tiket antrean yang disobek petugas. Begitu disobek, orang kedua dengan nomor sama ditolak.

> "Update-nya bersyarat: ubah ke `MINTING` hanya kalau id cocok **dan** status masih `PENDING`. Webhook pertama berhasil mengubah satu baris lalu mencetak tiket. Webhook kedua tidak menemukan baris `PENDING`, jadi tidak ada yang berubah dan prosesnya berhenti."

Ini juga contoh aturan **MySQL dulu, baru blockchain**: `MINTING` dicatat sebelum transaksi dikirim ke Sepolia.

## 3. Mint gagal: kompensasi dengan refund

1. Status jadi `MINTING` (MySQL dulu).
2. Wallet admin mengirim `mintTicket` ke Sepolia.
3. **Sukses:** simpan ke `ticket_cache`, status `PAID`, kirim notifikasi dan nota email.
4. **Gagal** (`catch` di [:1550](../backend/src/tickets/tickets.service.ts)) → `refundPaidOrder`:
   - minta Midtrans refund seluruh `totalPrice`,
   - refund berhasil → `REFUNDED`,
   - refund gagal → `FAILED`, diproses manual,
   - pembeli dapat notifikasi dan email.

Ini disebut **kompensasi** (*saga pattern*). MySQL, Midtrans, dan blockchain tidak bisa di-rollback bersama dalam satu transaksi, jadi langkah yang gagal dibatalkan dengan langkah balikan, yaitu refund.

> "Pembayaran dan blockchain tidak bisa dibungkus satu transaksi database. Jadi kalau mint gagal setelah uang masuk, sistem menjalankan kompensasi: refund otomatis lewat Midtrans dan status jadi `REFUNDED`. Kalau refund juga gagal, statusnya `FAILED` dan diproses manual."

Penguji berlatar sistem konvensional akrab dengan istilah *saga* dan *kompensasi*.
