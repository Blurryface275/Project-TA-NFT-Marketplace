# Sidang 02 — Login Gagal: Enumerasi dan Lockout

## Pertanyaan

1. Email benar tapi password salah, dan email tidak terdaftar: apakah responsnya sama? Kenapa penting?
2. Kalau salah berkali-kali, apa yang terjadi? Berapa kali, berapa lama dikunci?
3. Status kunci disimpan di mana, dan apa yang terjadi kalau backend restart?

Kode: `login` di [auth.service.ts:190](../backend/src/auth/auth.service.ts).

---

## 1. Respons sama, tapi waktunya beda

Pesannya sama: `'Email atau password salah'`. Tujuannya mencegah **user enumeration**: penyerang tidak bisa tahu email mana yang terdaftar.

**Celah yang bisa dikejar penguji:** waktu respons berbeda.

```ts
!!user && (await bcrypt.compare(loginDto.password, user.password))
```

Kalau email tidak terdaftar, `bcrypt.compare` dilewati, jadi responsnya sekitar 1 ms. Kalau email terdaftar, bcrypt jalan dulu, sekitar 70 ms. Penyerang bisa membedakan dari selisih waktu itu (*timing-based enumeration*).

Perbaikan: tetap jalankan `bcrypt.compare` terhadap hash palsu saat email tidak ditemukan.

Catatan lain: kalau halaman daftar menolak dengan "email sudah dipakai", enumerasi juga bisa lewat situ.

## 2. Aturan lockout yang sebenarnya ada di kode

```ts
export const MAX_FAILED_LOGINS = 10;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
```

- 10 kali gagal berturut-turut → email dikunci 15 menit.
- Setelah kunci habis, hitungan kembali ke 0 dan boleh salah 10 kali lagi, tanpa batas total.
- Login sukses → hitungan dihapus.

**Tidak ada batas total 100 di kode.** Angka 100 di NIST SP 800-63B adalah **batas atas** gagal berturut-turut yang diizinkan, bukan fitur wajib.

> "NIST membatasi maksimal 100 kali gagal berturut-turut. Saya pakai 10 kali dengan kunci 15 menit, jadi lebih ketat dari batas itu."

## 3. Disimpan di memori, bukan MySQL

`this.failedLogins` adalah `Map` di dalam `AuthService`. Komentar di [auth.service.ts:49](../backend/src/auth/auth.service.ts) sendiri menyebut ini *shortcut*.

Akibatnya:
- Backend restart → semua hitungan dan kunci hilang.
- Backend jalan lebih dari satu instance → hitungan tidak berbagi antar-instance.

> "Untuk skala prototipe saya simpan di memori. Kekurangannya, hitungan hilang saat restart dan tidak berbagi antar-instance. Untuk produksi, ini dipindah ke MySQL atau Redis."

Mengakui batasan lebih aman daripada klaim yang ternyata salah saat kode dibuka.

---

## Pertanyaan susulan yang mungkin

- **"Kuncinya per email. Saya bisa sengaja salah 10 kali pakai email orang lain supaya dia tidak bisa login."**
  Benar, ini *account lockout DoS*. Mitigasinya kunci sementara (15 menit, bukan permanen). Perbaikan lanjut: kunci per kombinasi email + IP.
- **"Kalau saya coba satu password umum ke 1.000 email berbeda?"**
  Itu *password spraying*, dan kunci per email tidak menangkapnya. Penahannya daftar password umum di `checkPassword`, jadi password lemah memang tidak bisa dipakai sejak daftar.
