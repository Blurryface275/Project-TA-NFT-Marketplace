# Kerangka Subbab 4.X — Desain Keamanan Data

> Kerangka penulisan Bab 4. Ditulis sebagai rancangan ("sistem akan ..."), tetapi setiap poin berkaca pada kode yang sudah ada.
> Isinya hanya mekanisme keamanan yang dirancang sendiri. Mekanisme standar (bcrypt, OTP, cookie) dan layanan yang tinggal dipasang (Midtrans signature, Turnstile, API key) tidak dimasukkan. Klasifikasi data on-chain/off-chain masuk ke subbab Desain Penyimpanan Data.
>
> Pola penulisan: setiap mekanisme kriptografi dijelaskan sebagai **pasangan alur "pembuatan" dan "verifikasi"**, masing-masing dengan satu diagram BPMN dan paragraf penjelasan.
> Bedanya dari contoh kakak tingkat: di sini ada **tiga** mekanisme kriptografi dengan tujuan berbeda (bukan satu ECDSA untuk semua). Tiap mekanisme punya alasan pemilihan algoritmanya sendiri, dan ditambah tabel struktur data yang ditandatangani.
>
> "Acuan kode" hanya untuk Edward, bukan untuk dikutip di naskah.

---

## 4.X DESAIN KEAMANAN DATA

Sub bab ini menjelaskan desain keamanan data yang digunakan dalam sistem jual beli tiket event berbasis *Non-Fungible Token*. Sebagian data dalam sistem ini dicatat di *blockchain* yang bersifat publik dan permanen, sehingga data yang sensitif tidak dapat disimpan apa adanya, namun keasliannya tetap harus dapat dibuktikan oleh sistem. Oleh karena itu, desain keamanan data dalam sistem ini dibangun di atas tiga mekanisme kriptografi yang masing-masing memiliki tujuan berbeda, yaitu *hashing* berkunci HMAC-SHA256 untuk melindungi identitas pengguna, tanda tangan digital ECDSA kurva P-256 melalui *passkey* untuk membuktikan kepemilikan tiket, serta tanda tangan digital terstruktur EIP-712 dengan kurva secp256k1 untuk mengotorisasi penerbitan tiket. Ketiga mekanisme tersebut kemudian dilengkapi dengan aturan keamanan yang ditanamkan langsung pada *smart contract* untuk menjaga integritas harga dan kepemilikan tiket. Pembahasan diawali dengan data yang diamankan, dilanjutkan dengan desain setiap mekanisme beserta alur pembuatan dan verifikasinya.

---

## 4.X.1 Data yang Diamankan

Berdasarkan hasil wawancara dan kuesioner yang telah dibahas pada Bab 3, ditemukan bahwa permasalahan keamanan pada sistem jual beli tiket event tidak hanya terjadi pada saat pembelian, tetapi juga pada saat tiket berpindah tangan dan pada saat tiket ditukarkan di lokasi acara. Seluruh narasumber wawancara mengonfirmasi bahwa data identitas calon pembeli, seperti Nomor Induk Kependudukan (NIK), nomor telepon, dan tanggal lahir, telah mereka pegang sebelum war tiket dimulai. Narasumber juga mengungkapkan adanya praktik joki yang menunggu di lokasi acara untuk menukarkan tiket pelanggannya menggunakan KTP milik joki sendiri. Di sisi lain, salah satu narasumber menyampaikan kekhawatiran terhadap risiko kebocoran data KTP yang dinilai sudah banyak beredar, sementara narasumber lainnya mengusulkan mekanisme kode OTP pada saat penukaran tiket. Temuan ini menunjukkan bahwa data identitas perlu dilindungi, namun sekaligus harus tetap dapat digunakan untuk membuktikan bahwa orang yang datang ke lokasi acara adalah pemilik tiket yang sah.

Hasil kuesioner memperkuat temuan tersebut. Sebanyak 83% responden pernah mendengar kasus tiket palsu dan 97% responden sering melihat tiket dijual kembali dengan harga jauh di atas harga resmi. Seluruh responden juga menyatakan lebih tenang apabila memegang kendali penuh atas tiket digital pada dompet digital milik sendiri dibandingkan sepenuhnya diserahkan pada server platform. Sementara itu, hasil analisis sistem sejenis menunjukkan bahwa platform konvensional masih mengandalkan QR code atau e-voucher statis yang disimpan pada server terpusat, sehingga tetap rawan untuk disalin dan dipalsukan.

Integrasi data tersebut dengan *blockchain* menimbulkan tantangan tersendiri. Data yang tercatat di *blockchain* bersifat publik dan tidak dapat dihapus, sehingga data yang sensitif tidak dapat disimpan apa adanya. Namun, sistem tetap harus mampu memverifikasi keaslian data tersebut setiap kali dibutuhkan. Oleh karena itu, data yang diamankan dalam sistem ini adalah sebagai berikut:

1. **Identitas Pengguna (NIK KTP)**
   NIK merupakan data pribadi yang dilindungi oleh UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi. Dalam sistem ini, NIK digunakan untuk mencegah satu orang memiliki banyak akun dan untuk mencocokkan identitas pengunjung dengan pemilik tiket di lokasi acara.
2. **Kunci Kendali Dompet Pengguna**
   Kunci ini menentukan siapa yang berhak atas seluruh tiket yang tersimpan di dalam dompet. Apabila kunci ini dipegang oleh pihak lain, termasuk oleh server platform, maka kendali penuh pengguna atas tiketnya tidak lagi terjamin.
3. **Bukti Kepemilikan Tiket di Lokasi Acara (QR Code)**
   QR code merupakan bukti yang ditunjukkan pengguna kepada petugas. Apabila QR code dapat disalin atau dikirimkan kepada orang lain, maka satu tiket dapat digunakan oleh pihak yang bukan pemiliknya.
4. **Otorisasi Penerbitan Tiket**
   Penerbitan tiket (*minting*) hanya boleh terjadi setelah pembayaran dinyatakan sah. Apabila otorisasi ini dapat dipalsukan atau digunakan ulang, maka tiket dapat diterbitkan tanpa melalui pembayaran.
5. **Harga Awal dan Kepemilikan Tiket**
   Harga awal tiket (`originalPrice`) menjadi patokan harga jual kembali, sedangkan data kepemilikan menentukan batas jumlah tiket yang dapat dimiliki setiap dompet. Kedua data ini harus terlindungi dari perubahan agar praktik calo dan penimbunan tiket dapat dicegah.

Ringkasan hubungan antara data yang diamankan, temuan pada Bab 3, dan mekanisme pengamanannya dapat dilihat pada Tabel 4.X berikut.

- **Tabel 4.X — Data yang diamankan dan mekanisme pengamannya**

| Data | Temuan Bab 3 | Mekanisme | Subbab |
|---|---|---|---|
| NIK KTP | Kekhawatiran kebocoran data KTP; joki menukar tiket dengan KTP sendiri | HMAC-SHA256 + pepper, tanpa simpan NIK mentah/foto; pencocokan dengan pemilik on-chain | 4.X.2 |
| Kunci dompet | 100% ingin kendali penuh atas tiket di dompet sendiri, tanpa wajib paham kripto | Passkey ECDSA P-256 di perangkat | 4.X.3 |
| QR tiket | QR/e-voucher statis di server terpusat mudah dipalsukan; usulan OTP saat penukaran | QR dinamis bertanda tangan passkey + status `used` | 4.X.4 |
| Otorisasi mint | 83% pernah mendengar kasus tiket palsu | EIP-712 + ECDSA secp256k1 | 4.X.5 |
| Harga & kepemilikan | 97% melihat markup tinggi; joki memborong tiket | Aturan smart contract (price-lock, allowlist, `maxPerWallet`) | 4.X.6 |

---

## 4.X.2 Desain Hashing Identitas (HMAC-SHA256)

Identitas pengguna dalam sistem ini direpresentasikan oleh NIK yang tertera pada KTP. Agar dapat digunakan untuk mencegah kepemilikan multi-akun dan mencocokkan pemilik tiket di lokasi acara, identitas tersebut perlu dicatat pada *smart contract* sehingga dapat dibaca oleh siapa pun di jaringan *blockchain*. Oleh karena itu, NIK tidak pernah disimpan dalam bentuk aslinya, melainkan diubah terlebih dahulu menjadi nilai *hash* menggunakan fungsi satu arah.

Penggunaan fungsi *hash* biasa seperti SHA-256 atau keccak256 tidak cukup untuk melindungi NIK. NIK hanya terdiri dari 16 digit angka dan memiliki pola yang dapat ditebak, yaitu kode wilayah, tanggal lahir, dan nomor urut. Akibatnya, jumlah kemungkinan NIK yang valid relatif kecil, sehingga pihak yang membaca nilai *hash* di *blockchain* dapat mencoba menghitung *hash* dari setiap kemungkinan NIK hingga menemukan nilai yang sama (*brute force*). Untuk mengatasi hal tersebut, sistem menggunakan *Hash-based Message Authentication Code* dengan fungsi SHA-256 (HMAC-SHA256). HMAC-SHA256 menggabungkan NIK dengan sebuah kunci rahasia (*pepper*) berupa minimal 32 karakter acak yang hanya disimpan di *server* sistem. Tanpa mengetahui *pepper* tersebut, pihak luar tidak dapat menghitung ulang nilai *hash* dari NIK tebakan, sehingga nilai *hash* yang tercatat secara publik tidak dapat dikembalikan menjadi NIK aslinya.

**Gambar 4.X — Alur Pembuatan Hash Identitas** (gambar: `design/whiteboard/7-keamanan-data/30-pembuatan-hash-identitas.png`):
Tahap registrasi: Masukkan NIK di form registrasi → Validasi 16 digit angka → Hitung HMAC-SHA256(pepper, NIK) → Cek keunikan hash (MySQL) → Simpan hash ke MySQL bersama akun (NIK mentah tidak disimpan).
Tahap aktivasi dompet: Buat passkey dan alamat dompet (status identitas PENDING) → Wallet Admin memanggil `registerIdentity` → Gateway: berhasil? → ACTIVE / aktivasi dibatalkan (passkey dihapus, wallet dikosongkan, FAILED).
(Gateway: NIK tidak valid / hash sudah terdaftar → registrasi ditolak.)

Seperti pada Gambar 4.X, proses pembuatan *hash* identitas terbagi menjadi dua tahap, yaitu tahap registrasi akun dan tahap aktivasi dompet. Pada tahap registrasi, pengguna memasukkan NIK sesuai KTP pada formulir registrasi bersama data akun lainnya. Sistem terlebih dahulu memastikan bahwa NIK terdiri dari tepat 16 digit angka. NIK tersebut kemudian diolah menggunakan HMAC-SHA256 dengan *pepper* milik sistem sehingga menghasilkan nilai *hash* sepanjang 32 *byte*. Nilai *hash* ini diperiksa keunikannya pada *database*. Apabila nilai yang sama sudah terdaftar pada akun lain, registrasi ditolak, sehingga satu NIK hanya dapat terikat pada satu akun. Apabila belum terdaftar, nilai *hash* disimpan pada *database* bersamaan dengan pembuatan akun pengguna, sedangkan NIK dalam bentuk aslinya tidak disimpan dan langsung dibuang setelah *hash* dihitung. Foto KTP juga tidak pernah diminta maupun disimpan oleh sistem.

Nilai *hash* belum dapat dicatat pada *smart contract* pada tahap registrasi karena pengguna belum memiliki alamat dompet. Pencatatan dilakukan pada tahap aktivasi dompet, yaitu setelah pengguna masuk dan membuat *passkey* yang menghasilkan alamat dompetnya. Sistem terlebih dahulu menyimpan alamat dompet pada *database* dengan status identitas menunggu, kemudian Wallet Admin mencatat nilai *hash* yang telah tersimpan ke dalam pemetaan `userIdentities` melalui fungsi `registerIdentity`, yang hanya dapat dipanggil oleh Wallet Admin. Pemetaan ini menghubungkan alamat dompet pengguna dengan nilai *hash* identitasnya. Apabila transaksi berhasil, status identitas pengguna menjadi aktif. Apabila transaksi gagal, aktivasi dibatalkan dengan menghapus *passkey* dan mengosongkan alamat dompet pada *database*, sehingga pengguna dapat mengulang aktivasi. Dengan demikian, satu NIK hanya terikat pada satu akun dan satu dompet.

**Gambar 4.X — Alur Verifikasi Hash Identitas** (dipakai di venue):
Start → Petugas memindai/memasukkan NIK dari KTP fisik → Hitung HMAC-SHA256(pepper, NIK) → Ambil `userIdentities[ownerOf(tokenId)]` dari blockchain → Gateway: sama? → Valid (lanjut) / Invalid (End ditolak).

Gambar 4.X menjelaskan alur verifikasi *hash* identitas yang dilakukan pada saat penukaran tiket di lokasi acara. Petugas memindai atau memasukkan NIK yang tertera pada KTP fisik pengunjung. Sistem kemudian menghitung ulang nilai *hash* dari NIK tersebut menggunakan HMAC-SHA256 dengan *pepper* yang sama. Selanjutnya, sistem membaca pemilik tiket dari *smart contract* dan mengambil nilai *hash* identitas yang terdaftar untuk dompet pemilik tersebut. Apabila kedua nilai *hash* sama, pengunjung dinyatakan sebagai pemilik sah tiket dan proses dapat dilanjutkan. Apabila berbeda, pengunjung ditolak masuk. Dengan cara ini, verifikasi dilakukan dengan membandingkan hasil *hash*, bukan dengan membuka kembali nilai *hash*, sehingga sistem tidak pernah perlu mengetahui NIK asli yang tersimpan. Mekanisme ini juga menjawab praktik joki yang ditemukan pada Bab 3, karena joki yang menukarkan tiket menggunakan KTP miliknya sendiri akan menghasilkan nilai *hash* yang berbeda dengan identitas pemilik tiket yang tercatat di *blockchain*.

Acuan kode: `backend/src/common/nik-hash.ts`, `auth.service.ts` (`register` ±64–122, `setupWallet` ±187–236, `registerIdentityOnChain` ±240–293), `tickets.service.ts` (±575–615), `TicketContract.sol` `registerIdentity`.

---

## 4.X.3 Desain Kriptografi Passkey (ECDSA P-256)

Paragraf alasan pemilihan:
- Pengguna umum tidak boleh dibebani *seed phrase* atau kunci privat. Passkey (WebAuthn) memakai ECDSA kurva P-256 yang kunci privatnya disimpan di Secure Enclave/TPM perangkat dan dibuka dengan biometrik/PIN.
- Kunci privat tidak pernah keluar dari perangkat. Server hanya memegang kunci publik, sehingga server pun tidak bisa bertindak atas nama pengguna.
- Satu pasangan kunci dipakai untuk dua hal: mengendalikan smart account ERC-4337 dan menandatangani QR tiket.

**Gambar 4.X — Alur Pembuatan Kunci Passkey dan Smart Account** (BPMN, lane: Pengguna, Perangkat, Sistem):
Start → Pengguna konfirmasi biometrik → Perangkat membuat pasangan kunci P-256 → Perangkat mengirim kunci publik (`pubX`, `pubY`) dan `credentialId` → Sistem menurunkan alamat smart account secara deterministik (CREATE2, Kernel v3.3) → Simpan kunci publik dan alamat dompet → End.

Paragraf: jelaskan bahwa alamat dompet sudah ada sebelum kontrak dompet di-deploy, sehingga pengguna tidak membayar gas.

Acuan kode: `frontend/src/lib/passkey.ts` `registerPasskey`, `auth.service.ts` (±125–130, ±211–214), `passkey-credential.entity.ts`.

---

## 4.X.4 Desain QR Tiket Dinamis

Paragraf alasan:
- QR statis (isi tetap, misalnya hanya `tokenId`) mudah disalin lewat screenshot atau dikirim ke orang lain. Ini salah satu bentuk pemalsuan tiket dari Bab 3.
- QR dirancang **dinamis**: dibuat ulang setiap kali ditampilkan, ditandatangani kunci passkey pemilik (4.X.3), dan hanya berlaku 60 detik.
- Di gerbang, QR menjadi bukti pertama ("tiket ini dipegang pemiliknya"). Pencocokan KTP fisik (4.X.2) menjadi bukti kedua ("orang ini pemiliknya").

- **Tabel 4.X — Isi QR tiket**

| Field | Fungsi |
|---|---|
| `tokenId` | Tiket yang ditunjukkan |
| `walletAddress` | Dompet yang mengaku sebagai pemilik |
| `signedAt` | Waktu QR dibuat, dasar masa berlaku 60 detik |
| `nonce` | Bilangan acak CSPRNG, membuat setiap QR unik |
| `signature` | Tanda tangan ECDSA P-256 dari passkey |
| `authenticatorData`, `clientDataJSON` | Data WebAuthn yang ikut ditandatangani |
| `credentialId` | Penunjuk kunci publik yang dipakai verifikasi |

**Gambar 4.X — Alur Pembuatan QR Tiket Dinamis** (lane: Pengguna, Perangkat):
Start → Pengguna membuka tiket → Susun challenge → Konfirmasi biometrik → Perangkat menandatangani dengan kunci privat → Bentuk QR (dibangkitkan di sisi client) → Tampilkan dengan hitung mundur 60 detik → End.

- **Tabel 4.X — Struktur challenge QR**

| Komponen | Isi | Fungsi |
|---|---|---|
| `Token#` | `tokenId` | Mengikat ke satu tiket |
| `Owner#` | Alamat dompet | Mengikat ke satu pemilik |
| `Nonce#` | Bilangan acak CSPRNG | Membuat setiap QR unik |
| `Time#` | Waktu penandatanganan | Membatasi masa berlaku |

Format: `NFTIX-AUTH:Token#<tokenId>:Owner#<wallet>:Nonce#<nonce>:Time#<signedAt>`

**Gambar 4.X — Alur Verifikasi QR Tiket di Gerbang** (lane: Petugas, Sistem, TicketContract):
Start → Petugas memindai QR → Gateway: umur ≤ 60 detik? → Gateway: tiket milik event petugas? → Gateway: tiket sudah `used`? → Gateway: dompet di QR = `ownerOf(tokenId)`? → Verifikasi NIK KTP fisik (alur 4.X.2) → Susun ulang challenge dari isi QR dan bandingkan dengan `clientDataJSON` → Cek flag *User Present* → Ambil kunci publik pemilik → Verifikasi ECDSA P-256 atas `authenticatorData ‖ SHA-256(clientDataJSON)` → Ubah status `used` secara atomik → `markUsed(tokenId)` on-chain → Valid (pengunjung masuk).
(Setiap gateway yang gagal → End ditolak. Jika `markUsed` gagal, status `used` di database dikembalikan.)

Paragraf: jelaskan mengapa screenshot QR tidak berguna (kedaluwarsa dalam 60 detik) dan mengapa QR tidak bisa dibuat orang lain (butuh kunci privat di perangkat pemilik). Kaitkan dengan usulan narasumber di 3.1.1 tentang OTP saat penukaran: tanda tangan passkey berfungsi seperti OTP, tetapi tidak dikirim lewat kanal yang bisa disadap dan tidak bisa diteruskan ke orang lain. Kaitkan juga dengan praktik joki di 3.1.1: joki yang membawa KTP-nya sendiri akan ditolak karena hash NIK-nya tidak cocok dengan pemilik tiket on-chain.

Paragraf anti-pemakaian ulang: nonce QR **tidak dicatat** server. Fungsinya hanya membuat setiap QR unik. Pemakaian ulang QR yang sama dalam jendela 60 detik dicegah oleh status tiket. Begitu verifikasi berhasil, status `used` diubah secara atomik (update bersyarat `used = 0 → 1`), lalu `markUsed` dipanggil on-chain. Scan kedua, termasuk yang serentak di gerbang lain, akan ditolak. QR yang gagal di tahap pencocokan NIK tidak mengubah status, sehingga masih bisa dicoba ulang dalam 60 detik. Ini aman karena tetap membutuhkan KTP fisik yang cocok.

Acuan kode: `TicketCard.tsx` (±99, ±216–223, ±272–285), `tickets.service.ts` (±456–800).

> Catatan: naskah menulis QR dibangkitkan di sisi client. Kode saat ini memakai `api.qrserver.com` (`TicketCard.tsx:283`), yang mengirim isi QR ke pihak ketiga. Sebaiknya kode diselaraskan.

---

## 4.X.5 Desain Kriptografi Otorisasi Minting (EIP-712)

Paragraf alasan pemilihan:
- Mint dikirim oleh Wallet Admin, tetapi smart contract tidak boleh percaya begitu saja. Kontrak harus bisa membuktikan bahwa mint tersebut sudah disetujui sistem setelah pembayaran sah.
- Dipakai ECDSA secp256k1 (kurva bawaan Ethereum yang bisa diverifikasi langsung di smart contract) dengan format EIP-712. Data yang ditandatangani terstruktur, bisa dibaca, dan terikat pada satu jaringan dan satu kontrak.

- **Tabel 4.X — Struktur data otorisasi mint (`MintAuth`)**

| Field | Tipe | Fungsi |
|---|---|---|
| `to` | `address` | Dompet penerima, sehingga tanda tangan tidak bisa dialihkan ke dompet lain |
| `eventId` | `uint256` | Event yang dibeli |
| `categoryId` | `uint256` | Kategori tiket |
| `nonce` | `uint256` | Sekali pakai, mencegah *replay* |

Domain: `name = "NFTix"`, `version = "1"`, `chainId` Sepolia, `verifyingContract` = alamat `TicketContract`.

**Gambar 4.X — Alur Pembuatan Tanda Tangan Otorisasi Mint** (lane: Sistem):
Start → Pembayaran dinyatakan sah → Susun `MintAuth` → Hitung digest EIP-712 → Tanda tangani dengan kunci `systemSigner` → Kirim `mintTicket` lewat Wallet Admin → End.

**Gambar 4.X — Alur Verifikasi Tanda Tangan di Smart Contract** (lane: TicketContract):
Start → Gateway: nonce sudah dipakai? → Susun ulang digest dari parameter → `ECDSA.recover` → Gateway: signer = `systemSigner`? → Tandai nonce terpakai → Cek event, kategori, kuota, `maxPerWallet` → Mint NFT dan kunci `originalPrice` → End.

Paragraf: tekankan bahwa verifikasi terjadi on-chain, sehingga penolakan tetap berlaku meskipun ada pihak yang memanggil kontrak secara langsung.

Acuan kode: `TicketContract.sol` (`MINT_TYPEHASH` ±60, `EIP712("NFTix","1")` ±106, `mintTicket` ±229–296), `tickets.service.ts` (±294–325).

---

## 4.X.6 Desain Aturan Keamanan Smart Contract

Paragraf: selain kriptografi, integritas data harga dan kepemilikan dijaga oleh aturan yang ditanam di smart contract. Aturan ini tidak bisa dilewati, bahkan oleh backend.

- **Tabel 4.X — Aturan keamanan smart contract**

| Aturan | Data yang dijaga | Cara kerja |
|---|---|---|
| Allowlist-restricted transfer | Kepemilikan tiket | `_update` menolak transfer jika pemanggil bukan `MarketplaceContract`. Mint dan burn tetap diizinkan |
| Resale price-lock | Harga tiket | Harga listing diambil dari `originalPrice`, bukan dari input penjual |
| Batas kepemilikan | Jumlah tiket per dompet | `walletPurchases < maxPerWallet`, dicek saat mint dan resale |
| Tiket terpakai dikunci | Status tiket | Tiket `used = true` tidak bisa dilisting atau ditransfer |
| Pembatasan pemanggil | Fungsi administratif | `onlyOwner` (event, kategori, identitas, signer) dan `onlyRelayer` (listing, resale) |

**Gambar 4.X — Alur Pemeriksaan Perpindahan Tiket (`_update`):**
Start → Gateway: mint/burn? → Ya: izinkan. Tidak: Gateway: pemanggil = Marketplace? → Tidak: tolak. Ya: Gateway: tiket sudah dipakai? → Gateway: penerima melebihi `maxPerWallet`? → Perbarui penghitung → Pindahkan kepemilikan → End.

Acuan kode: `TicketContract.sol` (`_update` ±369–391), `MarketplaceContract.sol` (`listTicket` ±64, `executeResale` ±91).
