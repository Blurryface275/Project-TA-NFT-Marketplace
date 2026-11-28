# 08 — Kualitas yang Dijanjikan

Fitur ngejawab "bisa apa". Dokumen ini ngejawab "**seberapa bagus**": cepat, aman, gampang dipakai, tahan banting. Tiap janji ada cara buktiinnya, biar ga cuma jadi kalimat bagus.

**Aturan keras:** angka yang belum diukur ditulis `[BUTUH DATA UJI]`, jangan ditebak. Angka tebakan bisa ditanya buktinya waktu sidang, dan kalau ga ada buktinya, seluruh dokumen ikut ga dipercaya.

## Benar

| Janji | Cara buktiinnya |
|---|---|
| Tiket ngikutin standar ERC-721, kebaca di alat mana pun | Cek di Etherscan Sepolia |
| Fitur keamanan utama punya test | 44 test Foundry + test Jest backend (`09-pengujian.md`) |
| Pemilik tiket yang tampil sama dengan blockchain. Kalau beda, blockchain yang benar | Bandingin `ticket_cache` dengan `ownerOf` |

## Cepat dan hemat

| Janji | Cara ngukurnya |
|---|---|
| Gas tiap fungsi kontrak: `[BUTUH DATA UJI]` | `forge test --gas-report` + struk transaksi asli di Sepolia |
| Dari "lunas" sampai tiket ada di dompet: `[BUTUH DATA UJI]` detik | Catat waktu webhook masuk dan waktu struk `mintTicket`. Pisahin waktu tunggu jaringan Sepolia (di luar kendali kita) dari waktu proses server |
| Halaman katalog dan detail kebuka: `[BUTUH DATA UJI]` detik | Waktu muat di browser |

Kenapa ini penting: tiga dari empat narasumber wawancara ngeluh situs tiket biasa ambruk waktu war tiket. Bayar gagal, halaman error, tiket hilang padahal udah di depan antrean.

## Nyambung sama dunia luar

| Janji | Cara buktiinnya |
|---|---|
| Tiket bisa dicek di Etherscan Sepolia tanpa aplikasi kita | Buka langsung di Etherscan |
| Jalan di browser HP maupun laptop | Coba di beberapa browser dan ukuran layar |
| Metadata tiket di IPFS pakai format JSON yang umum buat NFT | Buka link `tokenURI` |

## Gampang dipakai

Ini bobotnya paling besar, karena ini jawaban langsung buat masalah "orang awam ga bisa pakai blockchain".

| Janji | Cara buktiinnya |
|---|---|
| Daftar sampai punya dompet tanpa ngerti blockchain | Uji ke responden yang belum pernah pakai blockchain |
| Tampilan ga nunjukin istilah teknis (gas, minting, private key) tanpa penjelasan | Telaah semua teks di UI. UI udah full bahasa Indonesia |
| Ga perlu install apa pun, termasuk ekstensi browser | Telusuri alur daftar sampai beli |
| Pesan error nyebut penyebab dan harus ngapain, dalam bahasa Indonesia | Kumpulin semua pesan error. Alert browser udah diganti pesan di halaman |
| Skor kuesioner SUS: `[BUTUH DATA UJI]` | Kuesioner SUS ke responden |

## Tahan banting

Sistem ini nyentuh uang dan blockchain sekaligus. Gagal di tengah jalan bisa berarti orang udah bayar tapi ga dapet tiket, dan transaksi blockchain ga bisa dibatalin.

| Janji | Kondisi sekarang |
|---|---|
| Gagal di langkah mana pun ga bikin orang rugi bayar tanpa tiket | ✅ Cetak gagal → refund otomatis |
| Webhook dobel ga bikin tiket dobel | ✅ `midtrans_transaction_id` unik + cek status order |
| Tiap transaksi on-chain punya jejak di MySQL | ✅ Aturan MySQL dulu, baru blockchain |
| Struk transaksi dicek beneran sukses, bukan cuma "terkirim" | ✅ Helper `waitForSuccess` ngecek `receipt.status` |
| Event yang gagal on-chain bisa diulang | 🚧 Endpoint ada, tombol UI belum |
| Kalau Midtrans / Pinata / RPC mati, pengguna dikasih tahu jelas | Uji dengan layanan dimatikan |

## Aman

| Janji | Kondisi sekarang |
|---|---|
| NIK asli ga disimpan di mana pun | ✅ Cuma HMAC-SHA256 + pepper. Foto KTP ga diminta |
| Kunci wallet admin ga pernah dikirim ke browser | ✅ Cuma ada di `backend/.env` |
| Kuota, harga awal, dan jalur pindah tangan tetap berlaku walau server dibobol | ✅ Dijaga kontrak |
| Izin cetak terikat ke satu kontrak di satu jaringan, sekali pakai | ✅ Domain EIP-712 + `usedNonces` |
| Transfer di luar marketplace ditolak, termasuk lewat panggilan langsung ke kontrak | ✅ Override `_update` |
| Backend cuma bisa dipanggil frontend kita | ✅ `InternalApiGuard` + `x-internal-key`, kecuali webhook Midtrans |
| Halaman penting ngecek login dan peran | ✅ Cek tiket di gerbang dan bikin event khusus organizer |
| Karcis Turnstile dicek di server | ✅ Kalau secret key diisi |

**Janji yang paling nentuin:** aturan inti tetap berdiri walaupun server jatuh ke tangan penyerang. Makanya tiga aturan itu dijaga smart contract, bukan server.

## Gampang dirawat

| Janji | Kondisi sekarang |
|---|---|
| Versi compiler dan EVM dikunci di `foundry.toml` | ✅ Solidity 0.8.36, EVM prague |
| Aturan keamanan ga ditaruh di browser | ✅ Semua dicek ulang di backend |

## Angka yang masih harus diukur

Gas per fungsi · waktu lunas sampai tiket · waktu muat halaman · skor SUS. Setelah diukur, tulis angkanya **beserta cara ngukurnya**. Angka tanpa cara ukur sama rawannya kayak angka tebakan.
