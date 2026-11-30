# 02 — Fitur Sistem

Fitur dikelompokin per peran. ✅ jalan · 🚧 sebagian · ❌ belum ada.

Akun pembeli dan akun penyelenggara dipisah sejak daftar. Peran ditentuin waktu login: **ADMIN** (ada di tabel `admins` dan aktif), **ORGANIZER** (pengajuan organizer berstatus `ACTIVE`), **CUSTOMER** (punya baris `customers`), atau **ORGANIZER_PENDING** (akun penyelenggara yang belum disetujui, cuma bisa buka halaman pengajuan).

## Pembeli

| Fitur | Penjelasan singkat | Status |
|---|---|---|
| Daftar akun | Isi nama, email, password, dan NIK. NIK langsung di-hash, aslinya dibuang | ✅ |
| Verifikasi email | Kode OTP dikirim ke email, bisa minta kirim ulang | ✅ |
| Login | Email + password, sesi disimpan di cookie terenkripsi | ✅ |
| Aktivasi dompet | Bikin passkey, alamat dompet dihitung otomatis, hash NIK didaftarin ke kontrak | ✅ |
| Katalog event | Beranda dengan banner, daftar event yang udah aktif on-chain | ✅ |
| Beli tiket | Pilih kategori → Turnstile → bayar Midtrans → tiket dicetak ke dompet. 1 tiket per transaksi | ✅ |
| Flash sale | Halaman hitung mundur. Tombol beli baru kebuka pas `saleStartTime` | ✅ |
| Riwayat pesanan | Daftar order beserta statusnya | ✅ |
| Tiket saya | Daftar tiket NFT, nomor kursi, dan QR dinamis 60 detik | ✅ |
| Cek kepemilikan sendiri | Link transaksi Etherscan di riwayat pesanan, bisa dicek tanpa lewat server kita | ✅ |
| Jual lagi (resale) | Pasang tiket di marketplace, harganya otomatis = harga awal | ✅ |
| Batal jual | Tarik tiket dari marketplace selama belum dibeli | ✅ |
| Beli tiket resale | Bayar harga awal + biaya admin lewat Midtrans, tiket pindah ke dompet kita | ✅ |
| Info tiket terjual | Popup ke penjual: tiket laku dan dana bersih yang tercatat | ✅ |
| Nota pembelian via email | Setelah tiket (reguler atau resale) masuk dompet, nota dikirim ke email pembeli lewat Mailtrap: event, kategori, harga, biaya admin, ID tiket, link Etherscan | ✅ |
| Pengingat flash sale | Notifikasi sebelum penjualan dibuka | ❌ |
| Notifikasi tersimpan | Lonceng di navbar (jumlah belum dibaca, dicek tiap 30 detik) dan halaman `/dashboard/notifications`. Isinya: tiket berhasil dicetak, pembayaran batal, refund, listing resale dipasang / dibatalkan / terjual, beli resale berhasil / gagal, tiket dipakai di gerbang, keputusan organizer | ✅ |

## Penyelenggara (organizer)

| Fitur | Penjelasan singkat | Status |
|---|---|---|
| Akun organizer | Daftar di `/signup` dengan pilihan **Penyelenggara** (nama, email, password, tanpa NIK). Setelah verifikasi email dan masuk, isi pengajuan (perorangan / badan usaha) dengan NIB, NPWP, dan dokumen di `/dashboard/organizer/apply`. Baru dapat menu organizer setelah disetujui admin (status `ACTIVE`). Akun pembeli tidak bisa mengajukan diri jadi organizer. Organizer contoh tetap ada di seed | ✅ |
| Bikin event | Nama, tanggal, venue, gambar, `maxPerWallet`, jam buka flash sale, dan kategori tiket | ✅ |
| Kategori tiket | Nama, harga, dan kuota per kategori, didaftarin ke kontrak | ✅ |
| Event gagal on-chain bisa dicoba lagi | Endpoint `retry-chain` udah ada | 🚧 tombolnya di UI belum ada |
| Dashboard event | Tiket terjual, sisa kuota, jumlah yang udah check-in | ✅ |
| Scanner gerbang | Scan QR tiket + input NIK pengunjung, lalu tiket ditandai terpakai | ✅ |

Catatan: di kontrak, alamat "organizer" tiap event diisi wallet admin, karena yang ngirim transaksi memang wallet admin. Pembatasan "organizer cuma boleh ngurus eventnya sendiri" dijaga di backend.

## Admin sistem

| Fitur | Status |
|---|---|
| Verifikasi pengajuan organizer (`/admin/organizers`): antrean per status, lihat dokumen, checklist, setujui / tolak dengan alasan, tangguhkan / aktifkan lagi | ✅ |
| Email keputusan ke pemohon via Mailtrap (disetujui / ditolak + alasan) | ✅ |
| Kelola administrator (`/admin/admins`): tambah admin baru (password ikut aturan password sistem), nonaktifkan / aktifkan lagi admin lain. Admin tidak dihapus supaya jejak `verified_by` tetap ada, dan admin tidak bisa menonaktifkan dirinya sendiri | ✅ |
| Halaman pemantauan transaksi | ❌ |

Admin pertama dibuat lewat seed (`admin@nftix.com`), admin berikutnya ditambahkan lewat menu Kelola Administrator. Dokumen pengajuan disimpan di folder privat `backend/private-uploads/` dan dihapus begitu admin memutuskan.

## Yang jalan otomatis di belakang

| Proses | Kenapa perlu | Status |
|---|---|---|
| Tiket baru dicetak setelah Midtrans bilang lunas | Biar ga ada tiket gratis cuma karena browser ngaku udah bayar | ✅ |
| Webhook ganda ga bikin tiket dobel | Midtrans kadang ngirim notifikasi dua kali | ✅ |
| Kalau ga ada webhook, status dicek langsung ke Midtrans | Berguna waktu development di localhost | ✅ |
| Refund otomatis kalau cetak gagal setelah bayar | Biar orang ga rugi bayar tapi ga dapet tiket | ✅ |
| Tagihan Midtrans kedaluwarsa 10 menit, kuota ditahan 12 menit | Kuota ga ketahan selamanya sama orang yang ga jadi bayar | ✅ |
| Popup bayar ditutup terus dibuka lagi pakai tagihan yang sama | Biar ga bikin order baru tiap popup ditutup | ✅ |
| Gambar dan metadata diupload ke IPFS sebelum event dicatat on-chain | Biar tiket ga nunjuk ke alamat kosong | ✅ |
| Izin cetak EIP-712 dari backend | Orang ga bisa cetak tiket langsung lewat kontrak tanpa bayar | ✅ |
| Gas dibayar wallet admin | Pengguna ga perlu punya kripto | ✅ |
| Cache tiket di MySQL | Halaman "tiket saya" cepat tanpa harus nanya blockchain tiap kali | ✅ |
