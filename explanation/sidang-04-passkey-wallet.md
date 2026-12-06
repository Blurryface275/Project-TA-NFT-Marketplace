# Sidang 04 — Passkey dan Alamat Dompet

## Pertanyaan

1. Saat passkey dibuat, apa yang tetap di perangkat dan apa yang dikirim ke server?
2. Bagaimana alamat dompet muncul padahal tidak ada transaksi deploy? Jelaskan tanpa istilah EVM.
3. Kalau HP hilang, apa yang terjadi pada tiket?

---

## 1. Yang tinggal dan yang dikirim

| | Isi | Keterangan |
|---|---|---|
| Tetap di perangkat | **private key** | Di Secure Enclave / TPM, tidak pernah keluar |
| Dikirim ke server | `credential_id`, `public_key_x`, `public_key_y` | Disimpan di `passkey_credentials`, plus `counter` |

Public key **boleh** diketahui siapa saja, jadi itu yang dikirim.

### Urutan saat daftar passkey

`toWebAuthnKey` mode `Register` di [passkey.ts:39](../frontend/src/lib/passkey.ts):

1. Server passkey ZeroDev mengirim challenge (angka acak) ke browser.
2. Perangkat **membuat pasangan kunci baru**. Private key disimpan di chip aman.
3. Perangkat mengembalikan tiga hal sekaligus:
   - **public key** (`pubX`, `pubY`), langsung, **bukan** dihitung dari tanda tangan,
   - **`credential_id`**,
   - **challenge yang ditandatangani**, bukti kunci dibuat sekarang, bukan respons lama yang diputar ulang.
4. Frontend memakai public key untuk menghitung alamat dompet.
5. Frontend mengirim `pubX`, `pubY`, `credentialId`, `walletAddress` ke backend.

Analogi: public key itu nomor gembok, tanda tangan challenge itu bukti kamu pegang kuncinya sekarang. Gembok tidak dibuat dari buktinya.

> "Private key tidak pernah meninggalkan perangkat. Server hanya menyimpan public key, jadi kalau database bocor, penyerang tidak bisa memalsukan tanda tangan."

## 2. Alamat dihitung, bukan dibuat

`createKernelAccount` lalu `getAddress` ([passkey.ts:57](../frontend/src/lib/passkey.ts)) memakai CREATE2. Bahannya:
- alamat kontrak **factory** ZeroDev,
- **salt** (index akun),
- **kode awal dompet Kernel**, yang berisi konfigurasi validator passkey beserta public key-nya.

EntryPoint tidak jadi bahan langsung CREATE2, hanya dipakai untuk memilih versi Kernel.

> "Alamat dompet dihitung, bukan dibuat. Rumusnya hash dari alamat pabrik, salt, dan kode dompet yang berisi kunci publik passkey. Bahannya sama, hasilnya pasti sama, jadi alamatnya sudah ada sebelum dompetnya di-deploy. Mirip menghitung nomor rekening dari data nasabah sebelum rekeningnya dibuka."

### Lalu passkey dipakai untuk apa?

Dompet tidak pernah di-deploy dan semua transaksi dikirim wallet admin. Passkey dipakai untuk:
- **menentukan alamat** yang diikat ke hash NIK lewat `registerIdentity`,
- **menandatangani QR dinamis** di gerbang, supaya screenshot QR tidak bisa dipakai orang lain.

## 3. HP hilang

Alur `account-recovery`:

1. Pengguna login email + password, mengajukan pemulihan.
2. Admin menyetujui. Semua passkey lama dihapus ([account-recovery.service.ts:217](../backend/src/account-recovery/account-recovery.service.ts)), jadi HP yang hilang tidak bisa menandatangani QR lagi.
3. Pengguna mendaftarkan passkey baru. **Alamat dompet dan identitas on-chain tidak berubah** ([account-recovery.service.ts:124](../backend/src/account-recovery/account-recovery.service.ts)).

Tiket aman karena NFT tetap di alamat itu, dan transfer hanya bisa lewat wallet admin.

---

## Celah nyata: backend percaya alamat dari browser

`setupWallet` ([auth.service.ts:277](../backend/src/auth/auth.service.ts)) menyimpan `setupWalletDto.walletAddress` apa adanya, lalu memanggil `registerIdentity` ke alamat itu. Backend tidak menghitung ulang alamat, dan challenge pendaftaran diverifikasi server passkey ZeroDev, bukan backend.

Akibat: pengguna yang mengubah request bisa mendaftarkan alamat yang tidak terhubung ke passkey-nya. Dampak terbatas karena transfer tetap lewat wallet admin dan QR tetap dicek dengan public key tersimpan.

> "Saat ini alamat dihitung di klien. Perbaikannya, backend menghitung ulang alamat dari `pubX`/`pubY` dan menolak kalau berbeda."

## Pertanyaan susulan yang mungkin

- **"Alamat dihitung dari passkey lama. Passkey baru tidak menghasilkan alamat yang sama. Apa yang mengikat pengguna ke alamat itu sekarang?"**
  Catatan di MySQL dan hash NIK on-chain, bukan kunci kriptografinya. Ini konsekuensi desain gasless lewat wallet admin.
- **"Kalau penyerang tahu email dan password korban, dia bisa mengajukan pemulihan. Admin mengecek apa?"**
