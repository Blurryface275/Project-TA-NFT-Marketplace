# Sidang 03 — OTP Email

## Pertanyaan

1. Kode OTP dibuat pakai apa, berapa digit, berlaku berapa lama?
2. Disimpan di mana dan dalam bentuk apa?
3. Kalau penyerang menebak OTP berkali-kali, apa yang menghentikannya?

---

## 1. Pembuatan OTP

```ts
const otp = crypto.randomInt(100000, 1000000).toString();
const otpExpires = new Date(Date.now() + 10 * 60 * 1000);
```

([auth.service.ts:115-116](../backend/src/auth/auth.service.ts))

- 6 digit, dari `crypto.randomInt` (CSPRNG). Beda dengan `Math.random()` yang hasilnya bisa ditebak.
- Berlaku 10 menit.
- Dikirim lewat email (Mailtrap). Endpoint `resend-otp` membuat kode baru dan menimpa yang lama.

## 2. Disimpan di MySQL, dalam bentuk asli

Bukan di cache. OTP disimpan di tabel `users`:
- `emailVerificationToken`: kode OTP, **teks asli, tidak di-hash**,
- `emailVerificationExpires`: waktu kedaluwarsa.

Verifikasi di `verifyOtp` ([auth.service.ts:396](../backend/src/auth/auth.service.ts)): cek kode cocok, lalu cek belum kedaluwarsa.

> "OTP berumur pendek dan sekali pakai, jadi saya simpan apa adanya. Tapi kalau database bocor dalam 10 menit itu, OTP bisa dipakai. Idealnya OTP di-hash, misalnya SHA-256, karena verifikasinya cuma mencocokkan."

**Temuan:** OTP ikut ditulis ke log lewat `console.log` ([auth.service.ts:133](../backend/src/auth/auth.service.ts) dan [:464](../backend/src/auth/auth.service.ts)). Siapa pun yang bisa membaca log server bisa memverifikasi akun orang lain. Hapus sebelum demo, atau jelaskan bahwa itu untuk debugging di sandbox.

## 3. Belum ada batas percobaan

Tidak ada `Throttle` / rate limiting di backend. `verifyOtp` tidak menghitung percobaan salah. Satu-satunya pembatas adalah masa berlaku 10 menit.

Hitungan yang bisa dipakai penguji:
- 900.000 kemungkinan kode.
- 10 menit = 600 detik.
- Cukup sekitar 1.500 request per detik untuk mencoba semua. Script sederhana bisa mencapainya, apalagi `resend-otp` juga tidak dibatasi.

> "Saat ini belum ada batas percobaan OTP. Yang membatasi hanya masa berlaku 10 menit. Perbaikannya: maksimal 5 kali salah per OTP, setelah itu OTP dihanguskan dan pengguna harus minta kode baru."

---

## Pertanyaan susulan yang mungkin

- **"Password di-hash, OTP tidak. Kenapa beda?"** Lihat jawaban nomor 2.
- **"Kalau OTP salah terus, apa pengguna dikunci?"** Belum. Lihat nomor 3.
