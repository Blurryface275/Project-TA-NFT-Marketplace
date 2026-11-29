# 10 — Keterbatasan

Nulis kelemahan sendiri lebih baik daripada ditemuin penguji. Ga ada sistem keamanan yang nutup semua celah. Bedanya cuma: celahnya kita tahu atau nggak.

Tiap butir ditulis dengan pola: **batasnya apa → kenapa → seberapa besar → apa yang ngeredam.** Kolom "sifat" ngebedain tiga jenis:

- **Melekat**: ga bisa dihilangin pendekatan apa pun. Bukan kelemahan rancangan ini aja.
- **Pertukaran**: muncul karena milih satu hal dan ngorbanin hal lain.
- **Lingkup**: sengaja ga dikerjain di TA ini.

| # | Keterbatasan | Sifat |
|---|---|---|
| 1 | **Ikatan KTP bisa ditembus lewat jastip.** Calo dan jastip sering udah megang data KTP pembeli sebelum penjualan dibuka, jadi bisa daftar pakai identitas orang lain. Peredam: satu KTP tetap cuma satu akun, dan untung resale tetap nol. Borong pakai KTP pinjaman tetap ga untung | Melekat |
| 2 | **Cek NIK dobel bergantung ke server.** Kontrak ga tahu kalau dua dompet pakai KTP yang sama. Kunci uniknya di kolom `nik_hash` MySQL. Kalau server dibobol, cek ini ikut jebol, tapi kuota, harga awal, dan jalur pindah tangan tetap aman di blockchain | Pertukaran |
| 3 | **Keamanan hash NIK bergantung ke pepper.** NIK cuma 16 digit dengan pola yang bisa ditebak. Tanpa pepper, hash di blockchain bisa dibalikin pakai coba-coba. Kalau `NIK_HASH_PEPPER` bocor, risiko ini balik lagi. Pepper juga ga bisa diganti tanpa daftar ulang semua pengguna | Pertukaran |
| 4 | **Wallet admin pegang semua kendali on-chain.** Dia owner kontrak, `systemSigner`, relayer marketplace, dan "organizer" tiap event. Kalau `ADMIN_PRIVATE_KEY` bocor, penyerang bisa cetak tiket, daftarin identitas palsu, atau mindahin tiket yang lagi di-list. Peredam: kuncinya cuma ada di server, dan aturan harga resale tetap ga bisa diubah | Pertukaran |
| 5 | **Marketplace bisa mindahin tiket tanpa tanda tangan pemilik.** Disengaja biar resale ga nuntut pengguna paham blockchain. Artinya pengguna percaya ke kode `MarketplaceContract` dan ke backend yang jadi relayer-nya | Pertukaran |
| 6 | **HP hilang = ga bisa bikin QR bertanda tangan.** Belum ada pemulihan akun (ga ada di Proposal/Laporan). Tiketnya tetap aman di blockchain, dan di gerbang organizer bisa pakai mode manual (nomor tiket + NIK) | Lingkup |
| 7 | **Satu kontrak buat semua event = satu titik lemah.** Bug di `TicketContract` kena ke semua event. Peredam: satu kontrak bisa diuji menyeluruh, lebih terkendali daripada banyak kontrak | Pertukaran |
| 8 | **Satpam bot ga ngehentiin manusia.** Turnstile ngadang program otomatis, bukan orang yang kerja manual pakai banyak HP. Andalannya tetap untung resale nol + satu KTP satu akun + `maxPerWallet` | Melekat |
| 9 | **Jalan di Sepolia, bukan Ethereum asli.** Gas dan waktu konfirmasi di jaringan asli bisa beda | Lingkup |
| 10 | **Pembayaran cuma simulasi.** Ga ada uang nyata. Dana hasil resale buat penjual cuma dicatat di database, ga dicairkan | Lingkup |
| 11 | **Bergantung ke layanan luar**: Midtrans, Pinata, ZeroDev, Alchemy, Cloudflare. Kalau salah satu mati, alurnya ikut berhenti. Sistem cuma janji ngasih tahu dengan jelas | Pertukaran |
| 12 | **Biaya gas ga punya hitungan bisnis yang pasti.** Biaya admin Rp5.000 + 2,5% diasumsikan cukup buat nutup gas, tapi belum diukur terhadap harga gas sebenarnya | Lingkup |
| 13 | **Keputusan di gerbang tetap di tangan manusia.** Sistem cuma jawab "cocok / ga cocok". Mode manual juga ngelewatin cek tanda tangan QR | Melekat |
| 14 | **Passkey terikat ke satu domain.** Akun yang dibuat di `localhost` ga bisa dipakai di domain lain. Berpengaruh ke cara nguji dan cara responden daftar | Pertukaran |
| 15 | **Jam flash sale belum dijaga on-chain.** Dicek di backend pakai MySQL. Di kontrak, `saleStartTime` masih `0`. Tapi cetak tetap butuh tanda tangan backend, jadi orang ga bisa nyerobot lewat kontrak | Pertukaran |
| 16 | **QR tiket digambar layanan luar.** Gambar QR dibuat lewat `api.qrserver.com`, jadi isi QR (termasuk tanda tangan) lewat server pihak ketiga | Pertukaran |
| 17 | **Beberapa fitur di batasan Proposal belum ada**: tabel notifikasi (notifikasi sekarang lewat halaman + email Mailtrap, belum disimpan di MySQL), tombol coba lagi untuk event yang gagal on-chain | Lingkup |
| 18 | **Kinerja belum diukur.** Semua angka masih `[BUTUH DATA UJI]` (lihat `08-kualitas-yang-dijanjikan.md`) | Nunggu pengujian |
