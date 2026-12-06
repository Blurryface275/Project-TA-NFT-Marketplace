# Evaluasi Demo Final #1 (30 November 2026)

Sumber: rekaman `Demo Final #1.m4a` (92 menit), ditranskripsi otomatis dengan Whisper medium. Transkrip mentah ada di [demo-final-1-transkrip.txt](demo-final-1-transkrip.txt).

Catatan pembacaan:
- Transkripsi otomatis sering salah dengar ("enika" = NIK, "MiTrans" = Midtrans, "daerah buset" kemungkinan "database").
- Timestamp mengikuti rekaman.
- Mulai sekitar menit 67, isinya presentasi mahasiswa lain (supply chain / barcode). Yang dinilai hanya menit 03–67.
- Intonasi, nada, dan bahasa tubuh tidak bisa dinilai dari transkrip.

**Nilai keseluruhan: 6,5/10.** Demo jalan dan sistemnya utuh. Poin hilang karena dua jawaban salah dulu baru diralat, demo email gagal, dan beberapa jawaban sebenarnya sudah ada di kode tapi tidak disebut.

---

## Yang sudah bagus

| Menit | Bagian | Kenapa bagus |
|---|---|---|
| 27:57–29:20, 41:21 | Resale dan price-lock | Jelas. "Tidak ada jalur untuk mengubah harganya" kuat. Perbandingan biaya gas (ratusan rupiah) vs biaya admin juga meyakinkan. |
| 21:43–22:14 | Secure Enclave | Benar dan mudah dipahami. |
| 42:11–42:29 | Tujuan pasar sekunder | Alasannya manusiawi: "daripada uangnya hilang semua". |
| 40:59–41:15 | Status `used` on-chain setelah scan | Demo berhasil, buktinya terlihat. |

---

## Momen yang mengurangi nilai

### 1. Jawaban registrasi kebalik (05:24–06:41)

Ditanya apa yang terjadi saat klik daftar, jawaban awal "masuk ke database saja". Setelah ditanya "kok lama?", diralat jadi "NIK di-hash lalu dimasukkan ke blockchain".

**Ralatnya justru salah.** Di kode (`register`, [auth.service.ts:119-187](../backend/src/auth/auth.service.ts)), saat daftar **tidak ada transaksi blockchain**. Hash NIK hanya disimpan di MySQL (`kyc_records`). `registerIdentity` on-chain baru dipanggil saat aktivasi dompet (passkey), yaitu saat mau beli tiket pertama.

Yang membuat lambat adalah **pengiriman email OTP lewat Mailtrap**, yang ditunggu di dalam transaksi database ([auth.service.ts:137](../backend/src/auth/auth.service.ts)). Itu juga sebabnya halaman macet saat Mailtrap timeout di demo.

**Pelajaran:** setiap "apa yang terjadi waktu klik X", jawab urutan lengkap dari kode, bukan dari ingatan.

### 2. Demo email gagal (08:27–11:58)

Mailtrap timeout, sekitar 2 menit hening untuk debugging langsung.

**Siapkan cadangan:** akun yang sudah terverifikasi, rekaman layar alur daftar, atau tunjukkan OTP dari log.

### 3. Skenario kursi terakhir dijawab salah (13:17–16:08)

Pertanyaan: dua orang sama-sama dapat tagihan untuk kursi terakhir, dua-duanya bayar. Jawaban saat demo: "yang bayar duluan dapat, yang lain auto-refund".

**Jawaban yang benar sesuai kode:** kuota direservasi saat order dibuat, di dalam transaksi yang mengunci baris kategori (`pessimistic_write`). Orang kedua **tidak pernah dapat tagihan**, karena langsung ditolak dengan pesan "kuota sedang dalam proses pembayaran oleh pembeli lain". Skenario dua tagihan tidak bisa terjadi. Refund hanya untuk kasus mint gagal. Lihat [sidang-05-pembelian-tiket.md](sidang-05-pembelian-tiket.md).

### 4. Klaim "setiap fungsi pakai EIP-712" (20:27–20:42)

Tidak akurat. EIP-712 hanya dipakai di `mintTicket`. Fungsi lain dijaga `onlyOwner` atau cek `relayer`.

Klaim bahwa `tokenId` 9 digit membuat tiket tidak bisa ditebak juga lemah: di blockchain semua `tokenId` terlihat lewat event log. Jangan jadikan argumen keamanan.

### 5. "Siapa yang menyetujui allowlist?" tidak terjawab (30:36–31:19)

Penguji bertanya *who and how*. Jawaban saat demo: "otomatis, smart contract tidak bisa diubah".

**Jawaban yang benar:** owner kontrak (wallet yang men-deploy) memanggil `setMarketplace(alamat)` satu kali setelah deploy. Fungsi itu `onlyOwner`. Artinya klaim "tidak bisa diubah" juga tidak tepat: owner bisa mengganti alamat marketplace.

> "Yang menyetujui adalah pemilik kontrak, yaitu akun admin sistem yang men-deploy. Setelah deploy, admin mendaftarkan alamat kontrak marketplace resmi lewat `setMarketplace`. Hanya pemilik yang boleh memanggil fungsi itu, jadi kontrak buatan orang lain tidak akan pernah diizinkan memindahkan tiket."

### 6. Melemahkan argumen sendiri (38:56–39:07)

Sempat menyebut alamat dompet ditampilkan sebagai "verifikasi tambahan", lalu meralat: "atau sebenarnya nggak usah, karena malah menunjukkan kekurangannya… berarti nggak bisa dipercaya".

**Jangan ulangi.** Lebih baik: "Untuk petugas cukup ditampilkan status valid atau tidak. Detail teknis untuk keperluan audit."

### 7. Jawaban yang sudah ada di kode tapi tidak disebut (55:11–62:50)

Penguji khawatir EO bisa memainkan harga karena "harga baru masuk saat tiket dijual". Padahal kontrak sudah menjawabnya:

- Harga per kategori **dikunci on-chain saat event dibuat**: `addCategory` menyimpan `price` dan `quota` ([TicketContract.sol:151](../contracts/src/TicketContract.sol)). `originalPrice` diambil dari situ saat mint.
- Kontrak **punya** penjaga waktu buka: `mintTicket` menolak pembelian sebelum `saleStartTime` dengan `SalesNotStarted` ([TicketContract.sol:259](../contracts/src/TicketContract.sol)). **Tapi backend belum pernah memanggil `setSaleStartTime`**, jadi di Sepolia nilainya 0 dan jam buka hanya dijaga backend. Argumen ini baru berlaku setelah backend memanggil `setSaleStartTime` saat event dibuat.
- Kuota total per kategori terlihat on-chain, beserta jumlah yang sudah dicetak (`minted`).

> "Harga dan kuota tiap kategori sudah dicatat di blockchain sejak event dibuat, sebelum penjualan dibuka. Jadi siapa pun bisa memeriksa bahwa harga tidak berubah, dan berapa tiket yang sudah terjual."

### 8. Skenario EO bekerja sama dengan calo memakai identitas curian (45:25–51:06)

**Maksud pertanyaan dosen:** calo membuat 100 akun dengan KTP curian. EO bekerja sama dan menjual secara resmi ke 100 akun itu. Karena tiket baru dicetak setelah pembayaran, semua transaksinya terlihat sah.

**Jawaban saat demo:** "di luar ruang lingkup" lalu "kalau sudah di sistem tidak bisa". Ini keliru: skenario ini justru terjadi **di dalam** sistem, dan sistem memang tidak bisa mencegah pembeliannya.

**Jawaban yang jujur dan kuat:**

1. **Akui batasannya.** Verifikasi identitas saat ini hanya memastikan satu NIK satu akun. Sistem belum bisa memastikan NIK itu milik orang yang mendaftar, karena belum terhubung ke Dukcapil dan foto KTP sengaja tidak diminta (minimisasi data, UU PDP). Jadi 100 NIK curian bisa membuat 100 akun dan membeli 100 tiket.
2. **Tapi calo tidak bisa mengambil untung di dalam sistem.** Harga jual ulang terkunci sama dengan `originalPrice`.
3. **Dan calo sulit menjualnya di luar sistem.** Tiket tidak bisa dipindahkan ke dompet pembeli. Untuk masuk gerbang, pembeli butuh dua hal milik akun curian itu:
   - HP berisi passkey akun tersebut, untuk menampilkan QR yang ditandatangani,
   - KTP fisik dengan NIK yang cocok dengan hash NIK on-chain.
   Jadi calo harus menyerahkan HP dan KTP curian fisik ke setiap pembeli. Untuk 100 tiket, itu tidak praktis.
4. **Semua jejak tercatat on-chain** dan bisa diaudit setelah event: 100 tiket yang dicetak dalam hitungan detik setelah penjualan dibuka, dari akun-akun yang baru dibuat. Admin bisa menangguhkan EO.
5. **Kelemahan yang tersisa:** gerbang dijalankan oleh EO sendiri. Kalau EO ikut curang, petugasnya bisa meloloskan siapa saja. Sistem tidak bisa melindungi dari penjaga gerbang yang curang. Ini batasan yang harus diakui.

> "Untuk skenario itu, sistem saya tidak bisa mencegah pembeliannya, karena verifikasi KTP saya hanya menjamin satu NIK satu akun, belum memastikan NIK itu milik pendaftar. Tapi keuntungan calonya hampir hilang: di dalam sistem harga jual ulang terkunci, dan di luar sistem tiketnya tidak bisa dipindahkan. Pembeli harus membawa HP berisi passkey dan KTP fisik yang NIK-nya cocok dengan data di blockchain. Celah yang tersisa ada di petugas gerbang kalau EO ikut curang, dan integrasi verifikasi Dukcapil saya masukkan sebagai saran pengembangan."

**Saran pengembangan (Bab 7, bukan revisi kode):** verifikasi NIK ke Dukcapil, dan prosedur petugas mencocokkan foto KTP dengan wajah pembawa.

---

## Daftar revisi dari penguji

| # | Revisi | Menit | Status |
|---|---|---|---|
| 1 | Jelaskan alur tiap klik sampai tuntas: database, email, blockchain | 06:09–08:21 | Penjelasan |
| 2 | Bab 6 pakai angka, bukan hanya "berhasil / tidak". Buat script percobaan berulang untuk skenario calo (bypass harga, transfer di luar platform), laporkan jumlah percobaan dan tingkat keberhasilan | 16:08–18:09 | Wajib |
| 3 | Layar hasil scan untuk petugas jangan menampilkan data teknis yang membingungkan (`tokenId`, alamat dompet) | 36:43–39:21 | UI |
| 4 | Jelaskan siapa dan bagaimana alamat marketplace disetujui, dengan bahasa awam | 30:36–31:19 | Penjelasan |
| 5 | Pertimbangkan pre-mint semua tiket saat event dibuat (pemilik awal EO), supaya total tiket dan riwayat perpindahan bisa dilacak, termasuk perpindahan mencurigakan sebelum waktu jual | 55:11–62:50 | **Diskusikan dulu** |
| 6 | Pemulihan akun: buat UI untuk admin mencocokkan NIK, jangan buka database manual | 64:00–64:49 | **Sebagian sudah ada**: NIK dicocokkan otomatis saat pengguna mengajukan (`nikMatched`), jadi tinggal pastikan UI admin menampilkannya |
| 7 | Catat aksi tiap admin (audit log). Sekarang semua admin punya akses sama dan perubahan tidak terlacak | 64:58–65:44 | **Sebagian sudah ada**: keputusan organizer dan pemulihan akun mencatat admin yang memutuskan (`reviewed_by`). Aksi lain belum |
| 8 | Input NIK masih manual. Pertimbangkan OCR atau alat pembaca KTP | 22:33–25:38 | Opsional ("nanti baru dipikir" diucapkan dosen pembimbing, bukan Edward) |

### Catatan revisi nomor 5

Pre-mint mengubah alur di proposal ("mint setelah pembayaran berhasil"). Menurut `CLAUDE.md`, alur tidak boleh menyimpang dari proposal tanpa persetujuan. Diskusikan dengan pembimbing dulu.

Kemungkinan cukup dijawab dengan data on-chain yang sudah ada (bagian 7 di atas): harga, kuota, jumlah tercetak, dan waktu buka penjualan sudah tercatat sejak event dibuat.

### Catatan revisi nomor 2

Ini sejalan dengan rencana Tahap 5 di `CLAUDE.md` (uji keamanan: transfer P2P gagal, bypass price-lock gagal). Test Foundry bisa dipakai sebagai script percobaan berulang, misalnya fuzz test yang mencoba transfer langsung dan harga resale berbeda, lalu laporkan jumlah run dan jumlah yang berhasil (harusnya 0).

---

## Soal perhatian penguji

Tidak bisa dinilai dari audio. Dari transkrip, penguji terus mengajukan pertanyaan susulan yang spesifik dari menit 05 sampai 65 (kursi terakhir, allowlist, EO kolusi dengan calo, pemulihan akun, audit admin). Itu tanda mereka mengikuti. Ada obrolan di luar topik sekitar 23:45–26:20 dan 53:53–54:22, tapi transkripnya terlalu kacau untuk disimpulkan.

Delapan revisi di atas sebagian besar tambahan dan perbaikan penjelasan, bukan tanda desain sistemnya salah.
