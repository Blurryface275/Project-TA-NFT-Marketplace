# Contracts (Foundry)

Dua smart contract sistem tiket NFT. Solidity `0.8.36`, EVM `prague`, OpenZeppelin v5.

| File | Isinya |
|---|---|
| `src/TicketContract.sol` | NFT tiket (ERC-721 `NFTix`): event, kategori, `mintTicket` dengan izin EIP-712, kunci `originalPrice`, `maxPerWallet`, `userIdentities`, `markUsed`, transfer cuma lewat marketplace |
| `src/MarketplaceContract.sol` | Loket resale resmi: `listTicket`, `cancelListing`, `executeResale`, harga selalu = `originalPrice` |
| `test/TicketContract.t.sol` | 33 test |
| `test/MarketplaceContract.t.sol` | 11 test |
| `script/Deploy.s.sol` | Skrip deploy Foundry |

Penjelasan lengkap tiap fungsi ada di `docs/05-smart-contract.md`.

## Perintah

Jalanin dari Git Bash (Foundry ada di `~/.foundry/bin`):

```bash
forge build              # compile
forge test               # semua test
forge test -vvv          # detail kalau ada yang gagal
forge test --gas-report  # gas per fungsi (buat Bab 6)
forge snapshot           # simpan gas per test ke .gas-snapshot
forge fmt                # rapihin format
```

## Deploy

Deploy yang dipakai sehari-hari lewat backend, biar sekalian set `systemSigner` dan sambungin marketplace:

```bash
cd ../backend
npm run deploy:contract
```

Habis itu ikutin langkah "Deploy ulang kontrak" di `README.md` root, dan catat alamat barunya di `docs/kerja/alamat-kontrak.md`.

`contracts/.env` butuh `SEPOLIA_RPC_URL`, `PRIVATE_KEY`, dan `ETHERSCAN_API_KEY` kalau mau pakai `forge script` atau verifikasi di Etherscan. Jangan commit private key.
