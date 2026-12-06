# Sidang 01 — Registrasi: Password

> Latihan tanya jawab sidang. Penguji: paham sistem konvensional dan blockchain, tidak hafal EVM.

## Pertanyaan

1. Dari form di browser sampai ke database, password lewat mana saja dan diapakan di tiap titik?
2. Bentuk akhirnya di MySQL seperti apa? Algoritma apa, dan kenapa?
3. Saat login, bagaimana sistem tahu password benar kalau yang disimpan bukan password asli?

---

## 1. Alur password dari browser ke database

Jawab dengan **komponen**, bukan nama file.

1. **Browser → server action Next.js.** Zod mengecek format (`SignUpFormSchema` di `frontend/src/lib/definitions.ts`).
2. **Server action → backend NestJS** lewat REST dengan header `x-internal-key`.
3. **Backend validasi ulang.** DTO dicek, lalu `checkPassword` (`backend/src/common/password-policy.ts`) mengecek:
   - panjang minimal dan maksimal,
   - maksimal 72 byte (batas bcrypt),
   - tidak ada di daftar password umum.
4. **Hashing.** `bcrypt.genSalt(10)` lalu `bcrypt.hash` ([auth.service.ts:111-112](../backend/src/auth/auth.service.ts)).
5. **Simpan** hasil hash ke kolom `users.password`.

Validasi dilakukan dua kali karena frontend tidak bisa dipercaya: request bisa dikirim langsung tanpa lewat form.

`session.ts` **tidak** memproses password. File itu mengurus cookie sesi setelah login berhasil.

## 2. Bentuk di MySQL

**Salt dan cost adalah dua hal berbeda.** Jangan bilang "salt 10 putaran".

| Istilah | Arti | Fungsi |
|---|---|---|
| **Salt** | 16 byte acak, unik per pengguna, dibuat CSPRNG | Dua pengguna dengan password sama punya hash berbeda, rainbow table tidak berguna |
| **Cost 10** | 2^10 putaran hashing | Membuat brute force lambat |

Salt **disimpan menyatu** dengan hash dalam satu string di kolom `users.password`. Tidak ada kolom salt terpisah.

```
$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy
```

| Bagian | Isi |
|---|---|
| `$2b$` | versi bcrypt |
| `10$` | cost |
| 22 karakter berikutnya | salt (base64) |
| 31 karakter sisanya | hash |

Format ini standar bcrypt (*Modular Crypt Format*). Untungnya, kalau cost dinaikkan dari 10 ke 12, hash lama tetap bisa dicek karena cost tercatat di masing-masing string.

**Salt bukan rahasia.** Kalau database bocor, salt ikut bocor, dan itu tidak masalah. Bandingkan dengan NIK: NIK pakai HMAC + pepper (`NIK_HASH_PEPPER`) yang disimpan di `.env`, bukan di database.

**Kenapa bcrypt:** sengaja lambat dan cost-nya bisa dinaikkan. SHA-256 terlalu cepat untuk password, jadi brute force murah.

## 3. Verifikasi saat login

`bcrypt.compare` ([auth.service.ts:208](../backend/src/auth/auth.service.ts)):

1. Ambil string hash tersimpan.
2. Baca salt dan cost dari string itu.
3. Hash password input dengan salt dan cost **yang sama persis**.
4. Bandingkan hasilnya.

---

## Kalimat siap pakai

> "Password divalidasi dua kali, di frontend dengan Zod dan di backend dengan aturan NIST. Lalu di-hash dengan bcrypt cost 10. Salt dibuat acak per pengguna dan disimpan menyatu dengan hash dalam satu string di kolom `password`. Salt tidak perlu dirahasiakan, fungsinya membuat setiap hash unik."

## Pertanyaan susulan yang mungkin

- **"OWASP sekarang menyarankan Argon2id lebih dulu. Kenapa bcrypt?"**
  OWASP masih menerima bcrypt dengan cost minimal 10. Library-nya stabil di Node.js, dan batas 72 byte sudah ditangani di `checkPassword`.
- **"Kenapa ada batas 72 byte?"**
  bcrypt hanya membaca 72 byte pertama. Tanpa batas, dua password panjang yang awalnya sama akan dianggap sama.
