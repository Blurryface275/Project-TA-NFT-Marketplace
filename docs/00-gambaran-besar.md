# 00 — Gambaran Besar

## Masalahnya

Tiket konser sekarang kebanyakan cuma kode QR yang disimpan di database satu perusahaan. Masalahnya dua:

1. **Gampang dipalsuin.** QR bisa di-screenshot dan dijual ke beberapa orang sekaligus. Yang dateng duluan yang masuk, sisanya ketipu.
2. **Calo bebas naikin harga.** Begitu tiket pindah tangan lewat media sosial, penyelenggara udah ga bisa ngontrol harganya lagi. Tiket Rp500 ribu bisa dijual Rp2 juta.

## Solusinya

Setiap tiket kita jadiin **NFT** di blockchain Ethereum (jaringan latihan Sepolia). NFT itu kayak sertifikat digital yang ga bisa digandakan, dan siapa pemiliknya bisa dicek siapa aja.

Terus ada dua aturan yang ditanam langsung di smart contract, jadi ga bisa dilanggar siapa pun, termasuk kita sebagai pembuat sistem:

1. **Tiket cuma bisa pindah tangan lewat marketplace resmi.** Kirim langsung dari dompet ke dompet ditolak kontrak.
2. **Harga jual lagi dikunci sama dengan harga beli awal (`originalPrice`).** Ga bisa lebih mahal.

Hasilnya, calo ga dapet untung apa-apa dari borong tiket. Kalau ga ada untungnya, ya ga ada alasan buat jadi calo.

## Data survei

Dari wawancara 4 penyedia jasa titip / war tiket dan kuesioner 30 responden:

| Pertanyaan | Yang setuju |
|---|---|
| Sering lihat tiket dijual lagi jauh lebih mahal | 97% |
| Kuota tiket resmi habis dalam waktu ga wajar | 93% |
| Curiga ada bot waktu war tiket | 87% |
| Kenal korban tiket palsu | 83% |
| Terpaksa beli dari calo karena ga kebagian | 63% |
| Merasa aman beli dari calo | 50% |

Intinya: 63% terpaksa beli dari calo walaupun separuhnya sadar itu berisiko. Semua responden (100%) dukung sistem yang jamin keaslian dan batasi harga jual lagi, dan 97% mau coba teknologi baru asal ga ribet.

Makanya poin "ga ribet" itu penting banget. Pembeli di sistem ini:

- bayar pakai rupiah (Midtrans), bukan kripto,
- ga perlu install MetaMask atau ekstensi apa pun,
- ga perlu nyatet 12 kata rahasia,
- ga perlu punya ETH buat gas, karena gas dibayar wallet admin sistem.

## Tiga sasaran

1. **Keaslian bisa dicek sendiri.** Pemegang tiket bisa buktiin kepemilikannya lewat Etherscan, ga harus percaya server kita.
2. **Calo ga bisa untung.** Kontrak marketplace selalu pakai harga awal, ga ada celah buat masang harga lain.
3. **Orang awam bisa pakai.** Daftar, bayar, simpan tiket rasanya kayak belanja online biasa.

## Ide yang dibuang

| Ide | Kenapa dibuang |
|---|---|
| Tiket soulbound (ga bisa dipindah sama sekali) | Orang yang berhalangan dateng tetap berhak jual tiketnya. Yang kita batasi harganya, bukan hak jualnya |
| Commit-reveal dua tahap buat war tiket | Lambat dan bikin bingung pengguna. Gantinya: Turnstile + batas per dompet + gerbang waktu flash sale |
| Undian acak (Chainlink VRF) | Penjualan berbasis kuota udah cukup, ga perlu nambah biaya oracle |
| Paymaster ERC-4337 | Ga dipakai. Semua transaksi dikirim wallet admin backend, lebih sederhana dan gasnya ditutup dari biaya admin |
| Pemulihan akun (12 kata / perangkat cadangan) | Ga ada di Proposal maupun Laporan, jadi ga dikerjakan |

## Kondisi sekarang (28 November 2026)

- **Kontrak:** `TicketContract` dan `MarketplaceContract` udah selesai, lulus 44 test Foundry, dan aktif di Sepolia.
- **Backend:** NestJS 12 + MySQL. Daftar, login, aktivasi dompet, bikin event, beli tiket, resale, dan cek tiket di gerbang semuanya udah jalan.
- **Frontend:** Next.js 16. Tampilan udah bahasa Indonesia, ada banner di beranda.
- **Yang masih dikerjain:** pencatatan dana hasil resale buat penjual, plus beberapa sisa temuan audit (lihat `TASKS.md`).
