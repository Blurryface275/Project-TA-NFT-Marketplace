# 11 — Istilah

Kamus buat semua dokumen. Tiap istilah dijelasin pakai perumpamaan dulu, baru artinya.

## Dasar blockchain

- **Blockchain** — buku catatan yang salinannya ada di ribuan komputer. Sekali tercatat, ga bisa dihapus atau diubah diam-diam, karena harus ngebujuk ribuan komputer sekaligus.
- **Ethereum** — blockchain yang bisa ngejalanin program.
- **Sepolia** — "lapangan latihan" Ethereum. Uangnya mainan, cara kerjanya sama. Proyek ini jalan di sini.
- **Smart contract** — program yang hidup di blockchain. Aturannya jalan otomatis dan ga bisa dilanggar siapa pun, termasuk pembuatnya. Kayak mesin penjual otomatis.
- **Alamat dompet** — nomor rekening di blockchain. Terbuka, siapa aja bisa lihat isinya.
- **On-chain / off-chain** — di dalam blockchain (permanen, publik, mahal) / di luar blockchain (database biasa).
- **Gas** — "bensin" tiap transaksi. Di sini dibayar wallet admin, bukan pengguna.
- **RPC** — jalur "telepon" ke blockchain. Siapa aja bisa pakai tanpa lewat situs kita.
- **Testnet / mainnet** — jaringan latihan / jaringan beneran.
- **Nonce** — nomor sekali pakai, biar tanda tangan yang sama ga bisa dipakai dua kali.
- **Mint (nyetak)** — bikin NFT baru.
- **Revert** — kontrak nolak dan batalin transaksi.

## Dompet dan tanda tangan

- **EOA (dompet biasa)** — dompet yang dikendalikan satu kunci rahasia. Wallet admin itu jenis ini.
- **Wallet admin** — dompet milik sistem (`ADMIN_PRIVATE_KEY`) yang ngirim semua transaksi dan bayar gasnya.
- **Smart account** — dompet berupa program. Alamat dompet pengguna di sini dihitung sebagai smart account, tapi kontraknya ga pernah di-deploy.
- **ERC-4337 (Account Abstraction)** — standar biar orang bisa punya dompet blockchain tanpa ngurus kunci rahasia sendiri.
- **Kernel** — jenis smart account buatan ZeroDev (versi 3).
- **CREATE2** — cara ngitung alamat dompet secara pasti dari kunci publik, sebelum dompetnya dibangun. Kayak nomor rumah yang udah pasti sebelum rumahnya jadi.
- **Passkey** — kunci yang lahir dan tinggal di chip perangkat, dibuka pakai sidik jari / wajah / PIN. Gantiin password dan 12 kata rahasia.
- **WebAuthn** — aturan resmi cara browser pakai passkey.
- **TPM / Secure Enclave** — chip pengaman di Windows / Apple. Kunci di dalamnya bisa dipakai, tapi ga bisa disalin keluar.
- **Kunci publik / kunci rahasia** — gembok dan anak kuncinya. Gembok boleh dibagi, anak kunci ga pernah keluar.
- **P-256 (secp256r1)** — jenis kunci passkey.
- **secp256k1** — jenis kunci Ethereum, dipakai wallet admin.
- **Tanda tangan digital** — bukti matematis bahwa pemegang kunci rahasia nyetujuin sesuatu. Ga bisa dipalsuin, ga bisa disangkal.
- **ECDSA** — rumus di balik tanda tangan Ethereum dan passkey.
- **EIP-712** — format tanda tangan yang isinya kebaca manusia. Dipakai buat izin cetak dari backend.
- **`systemSigner`** — alamat yang tanda tangannya dipercaya kontrak buat izin cetak. Isinya wallet admin.

## Data dan penyimpanan

- **Hash** — sidik jari digital. Dari data bisa dibikin sidik jari, dari sidik jari **ga bisa** balik ke data. Bukan enkripsi.
- **HMAC-SHA256** — hash yang dicampur kunci rahasia. Dipakai buat NIK, biar orang ga bisa nebak NIK dari hash-nya.
- **Pepper** — bumbu rahasia yang sama buat semua orang, disimpan di server (`NIK_HASH_PEPPER`), bukan di database.
- **IPFS** — penyimpanan file tersebar. Alamat file = sidik jari isinya.
- **Pinata** — layanan yang jagain file IPFS biar ga hilang.
- **CID** — alamat file di IPFS.
- **Metadata** — keterangan tiket (nama event, venue, tanggal, kategori, gambar) dalam bentuk file JSON.
- **MySQL** — database biasa, lemari arsip kantor.
- **Cache** — salinan data biar cepat dibaca. `ticket_cache` itu salinan data tiket dari blockchain.
- **ERD** — gambar rancangan tabel database dan hubungannya.

## Pembayaran dan layanan luar

- **Midtrans (sandbox)** — kasir pembayaran, versi latihan pakai uang mainan.
- **Snap** — popup bayar Midtrans.
- **Webhook** — tanda terima resmi yang dikirim kasir langsung ke server.
- **Idempoten** — perintah yang sama dateng dua kali, hasilnya tetap satu. Penting buat webhook.
- **Refund** — uang dikembalikan, misalnya kalau tiket gagal dicetak setelah bayar.
- **Cloudflare Turnstile** — satpam yang ngebedain manusia sama robot di situs.
- **Alchemy** — penyedia jalur RPC ke Sepolia.
- **ZeroDev** — penyedia SDK smart account dan passkey server. Di sini cuma dipakai buat ngitung alamat dompet.

## Istilah proyek ini

- **NFT** — token digital yang cuma ada satu. Di sini satu NFT = satu tiket.
- **ERC-721** — standar resmi NFT.
- **`eventId`** — nomor pembeda event di dalam satu kontrak.
- **`tokenId`** — nomor tiket, 9 digit.
- **`originalPrice`** — harga beli awal, dicatat permanen, jadi patokan harga resale.
- **`maxPerWallet`** — batas tiket per dompet per event, diatur organizer.
- **Allowlist** — daftar pihak yang diizinkan. Isinya cuma satu: marketplace resmi.
- **`MarketplaceContract`** — satu-satunya loket tempat tiket boleh pindah tangan.
- **`TicketContract`** — pabrik tiket: nyetak dan ngatur tiket.
- **Resale / pasar sekunder** — jual lagi tiket ke orang lain.
- **Calo / scalping** — borong tiket buat dijual lagi lebih mahal.
- **Jastip** — jasa titip. Yang dititipin sering udah megang KTP penitip.
- **Joki** — orang yang nuker tiket orang lain di gerbang.
- **KYC** — pendaftaran identitas (di sini: NIK KTP).
- **NIK** — nomor induk di KTP, 16 digit.
- **Flash sale (war tiket)** — penjualan yang baru kebuka di jam tertentu, ada hitung mundurnya.
- **Dual scan** — cek di gerbang dua langkah: QR tiket + KTP.
- **Relayer** — pihak yang ngirimin transaksi atas nama orang lain. Di sini wallet admin.
- **MySQL dulu, baru blockchain** — aturan dosen: tulis status pending di MySQL sebelum kirim transaksi on-chain.
- **Kuota** — jumlah maksimal tiket per kategori.

## Alat pengembangan

- **Solidity** — bahasa smart contract.
- **Foundry / forge** — alat buat bangun dan nguji smart contract.
- **OpenZeppelin** — pustaka smart contract standar yang udah teruji.
- **NestJS** — kerangka server. **TypeORM** — penghubung server ke database.
- **Next.js** — kerangka situs web.
- **viem** — pustaka buat ngobrol sama blockchain dari JavaScript.

## Pengujian

- **Verifikasi** — udah dibangun dengan benar belum. **Validasi** — orang bisa makenya ga.
- **SUS** — kuesioner 10 pertanyaan standar buat ngukur kemudahan pakai, skornya 0–100.
- **`[BUTUH DATA UJI]`** — angka yang belum diukur. Bukan lupa.
