# Alamat Kontrak

> Catatan kerja, ga masuk buku. **Jangan taruh private key atau API key di sini**, tempatnya di `.env`.
> Kalau kontrak di-deploy ulang, update tabel ini.

## Sepolia Testnet (Chain ID 11155111)

| Apa | Alamat |
|---|---|
| `TicketContract` | [`0x189638720efc19bdb1207bc973060355cf0913f0`](https://sepolia.etherscan.io/address/0x189638720efc19bdb1207bc973060355cf0913f0) |
| `MarketplaceContract` | [`0x7ee8a72b86a0a388214d88c83f547fc3e8223de4`](https://sepolia.etherscan.io/address/0x7ee8a72b86a0a388214d88c83f547fc3e8223de4) |
| Wallet admin (pengirim transaksi, `systemSigner`, relayer marketplace, organizer on-chain) | [`0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA`](https://sepolia.etherscan.io/address/0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA) |

Sumbernya `backend/.env` per 28 November 2026.

## Layanan luar yang dipakai

| Layanan | Dipakai buat |
|---|---|
| Alchemy | RPC Sepolia buat backend |
| ZeroDev | Ngitung alamat smart account dari passkey (dompetnya ga di-deploy) |
| Midtrans Sandbox | Pembayaran simulasi |
| Pinata | Simpan gambar dan metadata tiket di IPFS |
| Cloudflare Turnstile | Saring bot waktu beli tiket |
| SMTP (Mailtrap) | Kirim kode OTP verifikasi email |
