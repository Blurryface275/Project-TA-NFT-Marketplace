# Rujukan Buku untuk Bab 4 — Desain Sistem

Semua buku di bawah terbit **2022 atau sesudahnya**. Nomor halaman diambil dari metadata resmi penerbit (Crossref/SpringerLink) atau dari daftar isi resmi penerbit (No Starch Press), **bukan dari tebakan**. Halaman yang ditulis adalah rentang bab; sebelum dikutip, buka babnya dan ambil halaman persis dari paragraf yang dipakai.

Cara buka: klik DOI. Buku Springer/Apress bisa diunduh penuh kalau login lewat jaringan atau akun perpustakaan kampus yang berlangganan SpringerLink. Kalau tidak, minta ke perpustakaan Ubaya.

---

## 4.1 Desain Arsitektur Sistem

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Hu, C. (2023). *An Introduction to Software Design: Concepts, Principles, Methodologies, and Techniques*. Springer. https://doi.org/10.1007/978-3-031-28311-6 | Bab 9 — Software Architecture and Architectural Views | 277–310 | Definisi arsitektur perangkat lunak, gaya client–server / berlapis, sudut pandang (*view*) arsitektur |
| Kim, S. D., & Kim, M. (2025). *Hands-on Software Architecture: Unified Architecture Process*. Springer. https://doi.org/10.1007/978-3-032-01184-8 | Bab 5 — Schematic Architecture Design | 111–147 | Cara menyusun diagram arsitektur awal (frontend–backend–blockchain–IPFS) |
| | Bab 7 — Design for Information View | 199–231 | Pembagian data antar komponen (dasar on-chain vs off-chain) |
| | Bab 8 — Design for Behavior View | 233–262 | Interaksi antar komponen per alur |
| | Bab 9 — Design for Deployment View | 263–286 | Penempatan komponen (server, Sepolia, Pinata) |
| Lano, K., & Yassipour Tehrani, S. (2023). *Introduction to Software Architecture: Innovative Design using Clean Architecture and Model-Driven Engineering*. Springer. https://doi.org/10.1007/978-3-031-44143-1 | Bab 1 — Introduction to Software Architecture Concepts | 11–34 | Konsep dasar arsitektur (alternatif / pendukung Hu) |

## 4.2 Desain Smart Contract dan Blockchain

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Zhang, W., & Anand, T. (2022). *Blockchain and Ethereum Smart Contract Solution Development: Dapp Programming with Solidity*. Apress. https://doi.org/10.1007/978-1-4842-8164-2 | Bab 3 — Blockchain Components and Architecture | 81–111 | Komponen arsitektur blockchain |
| | Bab 6 — Ethereum Architecture and Overview | 209–244 | Arsitektur Ethereum, EVM, akun, transaksi |
| | Bab 7 — Programming Smart Contract with Solidity | 245–318 | Struktur kontrak, *modifier*, *event*, *mapping* (`TicketContract`, `MarketplaceContract`) |
| | Bab 8 — Security Considerations | 319–339 | Celah kontrak (reentrancy, akses kontrol) → dasar aturan `_update` dan relayer-only |
| Lee, W.-M. (2023). *Beginning Ethereum Smart Contracts Programming: With Examples in Python, Solidity, and JavaScript* (2nd ed.). Apress. https://doi.org/10.1007/978-1-4842-9271-6 | Bab 6 — Getting Started with Smart Contracts | 145–166 | Siklus deploy dan pemanggilan kontrak |
| | Bab 12 — Creating Non-Fungible Tokens Using ERC-721 | 311–327 | **ERC-721: 1 NFT = 1 tiket**, `ownerOf`, `tokenURI`, metadata |

## 4.3 Desain Basis Data (ERD MySQL)

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Huawei Technologies Co., Ltd. (2023). *Database Principles and Technologies – Based on Huawei GaussDB*. Springer. https://doi.org/10.1007/978-981-19-3032-4 | Bab 2 — Basic Knowledge of Database | 41–86 | Model relasional, kunci primer/asing |
| | Bab 7 — Database Design Fundamentals | 245–285 | Tahapan desain basis data (konseptual → logis → fisik). **Cek dulu bagian ER/normalisasi di dalam bab ini sebelum dikutip untuk ERD.** |

> Catatan: Coronel & Morris, *Database Systems: Design, Implementation, and Management* edisi 14 (Cengage, 2023) adalah buku ERD yang paling umum dipakai (Modul 4 "Entity Relationship (ER) Modeling"), tetapi nomor halamannya tidak bisa dicek dari sumber online. Kalau perpustakaan punya edisi 14, itu pilihan yang lebih kuat untuk ERD.

## 4.4 Desain Proses Bisnis (BPMN)

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Weske, M. (2024). *Business Process Management: Concepts, Languages, Architectures* (4th ed.). Springer. https://doi.org/10.1007/978-3-662-69518-0 | Bab 3 — Business Process Modelling Foundation | 77–128 | Konsep model proses, aktivitas, *gateway* |
| | Bab 4 — Process Modelling Languages | 129–265 | **Notasi BPMN** (pool, lane, event, gateway) — dasar semua diagram 4.6 |
| | Bab 6 — Process Choreographies | 295–342 | Interaksi antar partisipan (pengguna, backend, Midtrans, kontrak) |
| | Bab 8 — Business Process Management Architectures | 387–420 | Hubungan model proses dengan arsitektur sistem |

## 4.5 Desain Keamanan Data (HMAC NIK, ECDSA passkey, EIP-712)

Halaman di bawah diambil dari daftar isi resmi No Starch Press (https://nostarch.com/download/SeriousCryptography2e_TOC.pdf).

| Buku | Bagian | Halaman | Dipakai buat |
|---|---|---|---|
| Aumasson, J.-P. (2024). *Serious Cryptography: A Practical Introduction to Modern Encryption* (2nd ed.). No Starch Press. ISBN 9781718503847. https://nostarch.com/SeriousCrypto | Bab 6 — Hash Functions (SHA family hlm. 126) | 115–137 | SHA-256, dasar hash NIK |
| | Bab 7 — Keyed Hashing; *The HMAC Construction* | 139–151 (HMAC: 144) | **HMAC-SHA256 + pepper untuk NIK** |
| | Bab 7 — *Replay Attacks* | 141 | Alasan nonce di izin cetak EIP-712 |
| | Bab 12 — Elliptic Curves; *Signing with Elliptic Curves*, *ECDSA Signature Generation / Verification* | 231–251 (ECDSA: 241–243) | **ECDSA P-256 (passkey) dan secp256k1 (systemSigner)** |
| | Bab 12 — *ECDSA with Bad Randomness* | 249 | Risiko implementasi ECDSA |
| | Bab 15 — Cryptocurrency Cryptography | 295–… | Kriptografi di sistem blockchain |

> EIP-712 dan ERC-4337 (Account Abstraction) tidak dibahas khusus di buku mana pun yang terverifikasi. Tetap pakai spesifikasi resminya (Bloemen et al., 2017; Buterin et al., 2021) dan Wang & Chen (2023) yang sudah ada di Daftar Pustaka.

## 4.x Keamanan Akses Backend (backend sebagai pusat kontrol, `InternalApiGuard`)

Pola di sistem ini terdiri dari tiga konsep:
1. **Backend for Frontend (BFF).** Browser tidak pernah memanggil backend langsung. Server Next.js (Server Actions) jadi perantara, jadi `INTERNAL_API_KEY` tidak pernah sampai ke browser.
2. **Satu titik kontrol (single entry point / API gateway).** Semua logika bisnis, kunci wallet admin, dan akses MySQL hanya ada di backend NestJS.
3. **Autentikasi antar layanan pakai API key / shared secret.** Header `x-internal-key` dicek `InternalApiGuard` dengan perbandingan waktu-konstan (`timingSafeEqual`). Pengecualiannya cuma webhook Midtrans, yang dicek lewat tanda tangan SHA-512.

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Kinikar, P. (2026). *Beyond Interfaces: Strategic Frontend Architecture for Digital Transformation*. Apress. https://doi.org/10.1007/979-8-8688-2961-1 | Bab 4 — Backend for Frontend | 57–64 | **Pola BFF**: server Next.js sebagai perantara browser ↔ backend |
| | Bab 20 — Security | 439–465 | Keamanan di sisi frontend (rahasia tidak dikirim ke browser) |
| De, B. (2023). *API Management: An Architect's Guide to Developing and Managing APIs for Your Organization* (2nd ed.). Apress. https://doi.org/10.1007/979-8-8688-0054-2 | Bab 2 — API Management | 27–47 | API sebagai satu pintu masuk terkontrol |
| | Bab 5 — API Patterns | 127–169 | Pola gateway / perantara API |
| | Bab 7 — API Security | 181–238 | **Autentikasi API key**, otorisasi, ancaman API |
| Jajodia, S., Samarati, P., & Yung, M. (Eds.). (2025). *Encyclopedia of Cryptography, Security and Privacy* (3rd ed.). Springer. https://doi.org/10.1007/978-3-030-71522-9 | Entri "Zero Trust Architecture" | 2809–2814 | Setiap permintaan wajib dibuktikan (tidak ada jalur yang dipercaya otomatis) → alasan semua endpoint dijaga guard |

> Judul bab di atas sudah dicek dari metadata penerbit, tapi isi babnya belum dibaca. Sebelum mengutip, pastikan bab De (2023) Bab 7 memang membahas API key dan Bab 5 membahas gateway.
> Mekanisme *Guard* sendiri adalah fitur NestJS (dokumentasi resmi: https://docs.nestjs.com/guards). Untuk daftar ancaman, OWASP API Security Top 10 2023 (API2:2023 Broken Authentication) bisa jadi pendukung non-buku.

## 4.x Desain API (backend NestJS)

| Buku | Bab | Halaman | Dipakai buat |
|---|---|---|---|
| Dominte, I. (2023). *Web API Development for the Absolute Beginner*. Apress. https://doi.org/10.1007/978-1-4842-9348-5 | Bab 1 — Introducing Web API | 3–18 | Konsep REST / Web API |
| | Bab 4 — Web API: Building Blocks | 75–130 | Resource, endpoint, metode HTTP, status code |
| | Bab 12 — Documenting the API | 333–355 | Dasar tabel desain endpoint |

---

## Yang belum bisa dicek halamannya

- Richards, M., & Ford, N. (2025). *Fundamentals of Software Architecture* (2nd ed.). O'Reilly. ISBN 9781098175504. Ada bab *Layered Architecture Style*, *Service-Based Architecture Style*, *Diagramming Architecture*. Halaman tidak terbuka secara publik.
- Antonopoulos, A. M., Wood, G., dkk. (2025). *Mastering Ethereum* (2nd ed.). O'Reilly. ISBN 9781098168414. Edisi baru dari buku yang sudah dikutip di Bab 2 (edisi 2018). Bab 5 Wallets, Bab 7 Smart Contracts and Solidity, Bab 9 Smart Contract Security, Bab 10 Tokens, Bab 12 Decentralized Applications. Isinya terbuka di https://github.com/ethereumbook/ethereumbook (cabang `develop`), tapi versi itu tidak punya nomor halaman cetak.
- Zimmermann, O., dkk. (2022). *Patterns for API Design*. Addison-Wesley. Halaman tidak terbuka secara publik.
