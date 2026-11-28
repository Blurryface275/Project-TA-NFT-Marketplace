# 05 — Smart Contract

Ada dua kontrak di `contracts/src/`, ditulis pakai Solidity 0.8.36 dan OpenZeppelin v5.

- **`TicketContract`** — pabrik tiketnya. NFT ERC-721 dengan nama `NFTix` (simbol `NFTIX`).
- **`MarketplaceContract`** — satu-satunya loket resmi buat jual lagi tiket.

Pemilik (`owner`) kedua kontrak dan relayer marketplace adalah wallet admin backend. Alamat yang lagi aktif ada di `kerja/alamat-kontrak.md`.

## Siklus hidup satu tiket

```mermaid
stateDiagram-v2
    [*] --> Aktif: mintTicket (setelah bayar)
    Aktif --> DijualLagi: listTicket
    DijualLagi --> Aktif: cancelListing
    DijualLagi --> Aktif: executeResale (pindah ke pembeli baru)
    Aktif --> Terpakai: markUsed (di gerbang)
    Terpakai --> [*]
```

Tiket yang udah terpakai ga bisa dijual lagi dan ga bisa dipindah.

## Data yang disimpan `TicketContract`

| Data | Isinya |
|---|---|
| `EventInfo` per `eventId` | ada/tidak, alamat organizer, waktu event, `maxPerWallet`, `salesOpen`, `saleStartTime` |
| `TicketCategory` per event + kategori | harga, kuota, jumlah yang udah tercetak |
| `TicketInfo` per `tokenId` | `eventId`, `categoryId`, `originalPrice`, `used` |
| `userIdentities` | alamat dompet → hash NIK (`bytes32`) |
| `walletPurchases` | berapa tiket yang dipegang tiap dompet per event |
| `usedNonces` | nonce izin cetak yang udah kepake |
| `_eventURIs` | link metadata IPFS per event (`ipfs://...`) |

## Fungsi-fungsi `TicketContract`

| Fungsi | Siapa yang boleh | Gunanya |
|---|---|---|
| `createEvent(eventId, organizer, waktu, maxPerWallet, eventURI)` | owner | Daftarin event baru. Ditolak kalau waktunya udah lewat |
| `addCategory(eventId, categoryId, harga, kuota)` | owner | Tambah kategori tiket |
| `setSalesOpen(eventId, buka)` | owner / organizer event | Buka-tutup penjualan |
| `setSaleStartTime(eventId, jam)` | owner / organizer event | Atur jam buka flash sale on-chain |
| `registerIdentity(alamat, hashNIK)` | owner | Catat hash NIK pemilik dompet |
| `mintTicket(to, eventId, categoryId, nonce, ttd)` | siapa aja, **asal bawa tanda tangan `systemSigner`** | Cetak tiket |
| `markUsed(tokenId)` | pemilik tiket / organizer event / owner | Tandai tiket terpakai |
| `setMarketplace`, `setSystemSigner` | owner | Sambungkan marketplace dan penandatangan |
| `getTicket`, `getEvent`, `getUserIdentity`, `getWalletPurchases`, `isNonceUsed`, `tokenURI` | siapa aja | Baca data |

## Gimana `mintTicket` jaga dirinya

Urutan ceknya:

1. Alamat penerima ga boleh kosong, `systemSigner` harus udah diset.
2. Nonce belum pernah dipakai (anti *replay*).
3. Bangun ulang pesan EIP-712 `MintAuth(to, eventId, categoryId, nonce)`, pulihkan penandatangannya pakai `ECDSA.recover`, dan pastiin itu `systemSigner`.
4. Tandai nonce udah kepake.
5. Event ada, penjualan buka, dan jam flash sale udah lewat.
6. Kategori ada dan kuotanya belum habis.
7. Dompet belum melewati `maxPerWallet`.
8. Hitung `tokenId` 9 digit (dari hash event + kategori + nomor urut), simpan `originalPrice` = harga kategori, lalu `_safeMint`.

Karena butuh tanda tangan backend, orang yang langsung manggil kontrak lewat RPC tanpa bayar ga bakal bisa nyetak tiket.

Catatan: jam flash sale sekarang dicek di backend pakai `saleStartTime` di MySQL. Nilai on-chain-nya masih `0` karena backend belum manggil `setSaleStartTime`.

## Aturan anti-calo

**1. Transfer cuma lewat marketplace.** Semua perpindahan NFT di OpenZeppelin v5 lewat fungsi `_update`. Kita override fungsi itu:

- cetak (dari alamat kosong) dan bakar (ke alamat kosong) dibolehin,
- selain itu, kalau yang manggil bukan `marketplaceAddress`, langsung `TransferNotAllowed`,
- tiket yang udah `used` ga bisa dipindah,
- dompet penerima juga dicek `maxPerWallet`, terus hitungan `walletPurchases` penjual dikurangi dan pembeli ditambah.

Jadi `transferFrom` atau `safeTransferFrom` dari dompet ke dompet pasti gagal.

**2. Harga dikunci.** Struct `Listing` di marketplace isinya `seller`, `price`, `active`. `price` ga pernah diambil dari input, selalu dibaca dari `originalPrice` tiket. Ga ada parameter harga yang bisa dimainin.

**3. Marketplace otomatis diizinkan.** `isApprovedForAll` dioverride biar marketplace selalu boleh mindahin tiket. Penjual ga perlu nyetujuin apa-apa secara on-chain.

## Fungsi-fungsi `MarketplaceContract`

Semua fungsi tulis cuma bisa dipanggil `relayer` (wallet admin).

| Fungsi | Ngecek apa |
|---|---|
| `listTicket(tokenId, seller)` | Belum di-list, `seller` beneran pemilik, tiket belum dipakai, event belum lewat. Harga diambil dari `originalPrice` |
| `cancelListing(tokenId)` | Listing-nya memang aktif |
| `executeResale(tokenId, buyer)` | Listing aktif, pembeli bukan alamat kosong dan bukan penjualnya, event belum lewat. Listing dihapus dulu, baru `transferFrom` (pola *checks-effects-interactions*) |
| `setRelayer(alamat)` | Cuma owner |

## Pengujian

`forge test` di folder `contracts/` jalanin 44 test: 33 di `TicketContract.t.sol` dan 11 di `MarketplaceContract.t.sol`. Detailnya di `09-pengujian.md`.
