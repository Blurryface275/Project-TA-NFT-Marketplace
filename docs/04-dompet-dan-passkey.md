# 04 — Dompet dan Passkey

## Passkey itu apa

Passkey itu kunci digital yang dibuat dan disimpan di chip pengaman perangkat (TPM di Windows, Secure Enclave di iPhone/Mac). Bukanya pakai sidik jari, wajah, atau PIN perangkat.

Kuncinya sepasang:

- **kunci rahasia**, ga pernah keluar dari chip, ga bisa disalin,
- **kunci publik** (titik X dan Y di kurva P-256), boleh dibagi ke siapa aja.

Ibaratnya gembok dan anak kunci. Gemboknya (kunci publik) kita kasih ke server. Anak kuncinya tetap di HP pengguna.

## Dari passkey jadi alamat dompet

1. Waktu aktivasi, browser bikin passkey baru lewat WebAuthn.
2. ZeroDev SDK (`@zerodev/passkey-validator`, Kernel v3, EntryPoint v0.7) ngambil kunci publik itu dan ngitung alamat smart account-nya.
3. Hitungannya pakai **CREATE2**, jadi hasilnya selalu sama untuk passkey yang sama, walaupun kontrak dompetnya belum pernah dibuat di blockchain.
4. Alamat itu disimpan di `customers.wallet_address` dan jadi pemilik tiket NFT.

Kalau mau dibayangin: CREATE2 itu kayak nomor rumah yang udah pasti dari sertifikat tanahnya, padahal rumahnya belum dibangun. Surat (tiket NFT) tetap bisa dikirim ke alamat itu.

## Kenapa dompetnya ga pernah di-deploy?

Karena pengguna ga pernah perlu ngirim transaksi sendiri. Semua transaksi (cetak, resale, tandai terpakai) dikirim wallet admin backend. Dompet pengguna cukup jadi **alamat penerima** NFT.

Akibatnya:

- ga ada Bundler, Paymaster, atau UserOperation yang dipakai,
- pengguna ga butuh ETH sama sekali,
- biaya gas ditanggung wallet admin, dibiayai dari biaya admin pembelian.

## Passkey dipakai buat apa lagi?

Buat **QR tiket**. Di halaman "Tiket Saya", QR dibuat ulang tiap 60 detik. Isinya ditandatangani pakai passkey (tanda tangan P-256), lalu backend ngecek tanda tangan itu pakai kunci publik yang tersimpan di `passkey_credentials`.

Jadi QR itu bukti bahwa yang nunjukin tiket beneran megang perangkat pemilik dompet, bukan orang yang cuma punya screenshot.

## Dua jenis kunci di sistem ini

| | Passkey pengguna | Wallet admin |
|---|---|---|
| Jenis kurva | P-256 (secp256r1) | secp256k1 (kunci Ethereum biasa) |
| Disimpan di | Chip perangkat pengguna | `ADMIN_PRIVATE_KEY` di `backend/.env` |
| Dipakai buat | Nentuin alamat dompet, tanda tangan QR tiket | Kirim semua transaksi, tanda tangan izin cetak EIP-712 (`systemSigner`) |
| Dicek di mana | Backend, waktu scan di gerbang | Kontrak, di `mintTicket` pakai `ECDSA.recover` |

## Data passkey di database

Tabel `passkey_credentials` nyimpen `credential_id`, `public_key_x`, dan `public_key_y`, nyambung ke tabel `customers`. Ga ada yang rahasia di sini, semuanya bagian publik.

## Kalau HP hilang gimana?

Sistem ini **belum punya pemulihan akun** (ga ada 12 kata cadangan atau perangkat kedua), karena memang ga ada di Proposal maupun Laporan.

Dampaknya:

- Tiketnya tetap aman di blockchain, ga ikut hilang.
- Tapi pengguna ga bisa bikin QR bertanda tangan dari perangkat baru.
- Di gerbang, organizer masih bisa pakai mode manual (nomor tiket + NIK). Cek NIK ke blockchain tetap jalan, jadi tetap aman dari joki.

Passkey yang tersinkron (misalnya iCloud Keychain atau Google Password Manager) biasanya ikut pindah ke HP baru, jadi kasus ini lebih jarang dari kedengarannya.
