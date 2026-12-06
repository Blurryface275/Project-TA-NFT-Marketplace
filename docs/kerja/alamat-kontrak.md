# Alamat Kontrak

> Catatan kerja, ga masuk buku. **Jangan taruh private key atau API key di sini**, tempatnya di `.env`.
> Kalau kontrak di-deploy ulang, update tabel ini.

## Sepolia Testnet (Chain ID 11155111)

| Apa | Alamat |
|---|---|
| `TicketContract` | [`0xe34841337d857185110edad4f2d064b52ac88757`](https://sepolia.etherscan.io/address/0xe34841337d857185110edad4f2d064b52ac88757) |
| `MarketplaceContract` | [`0x84f888c58215768d425a0a7499de277e3c667889`](https://sepolia.etherscan.io/address/0x84f888c58215768d425a0a7499de277e3c667889) |
| Wallet admin (pengirim transaksi, `systemSigner`, relayer marketplace, organizer on-chain) | [`0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA`](https://sepolia.etherscan.io/address/0x8C2CF82F28567478eE12d2fDE1bF6E7304D1e0DA) |

Sumbernya `backend/.env` per 7 Desember 2026 (deploy ulang arsitektur 2 tahap `preMint`, source terverifikasi di Etherscan).

Kontrak lama (`TicketContract` `0x189638720efc19bdb1207bc973060355cf0913f0`, `MarketplaceContract` `0x7ee8a72b86a0a388214d88c83f547fc3e8223de4`) udah ga dipakai. Isinya build lama: event `TicketMinted` belum punya `seatNumber`, jadi beda sama source di repo.

Cara deploy ulang:

```bash
cd contracts
PRIVATE_KEY=<ADMIN_PRIVATE_KEY> forge script script/Deploy.s.sol --rpc-url <SEPOLIA_RPC_URL> --broadcast --skip-simulation --slow
```

`--skip-simulation` wajib. Simulasi lokal Foundry 1.7.1 ngitung gas deploy ~3,4 juta, padahal node Sepolia sekarang minta ~18,4 juta (biaya bikin state lebih mahal). Tanpa flag ini transaksi `CREATE` kehabisan gas. Habis deploy: update alamat di `backend/.env` dan `frontend/.env.local`, lalu daftarin ulang event (`retry-chain`) dan identitas pembeli.

## Layanan luar yang dipakai

| Layanan | Dipakai buat |
|---|---|
| Alchemy | RPC Sepolia buat backend |
| ZeroDev | Ngitung alamat smart account dari passkey (dompetnya ga di-deploy) |
| Midtrans Sandbox | Pembayaran simulasi |
| Pinata | Simpan gambar dan metadata tiket di IPFS |
| Cloudflare Turnstile | Saring bot waktu beli tiket |
| SMTP (Mailtrap) | Kirim kode OTP verifikasi email |
