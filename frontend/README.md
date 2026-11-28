# Frontend (Next.js)

Tampilan web sistem tiket NFT. Next.js 16 (App Router) + TypeScript + Tailwind. Ngobrol ke backend lewat Server Actions, jadi `INTERNAL_API_KEY` ga pernah nyampe ke browser.

## Jalanin

```bash
npm install
npm run dev          # http://localhost:3000
npm run dev:https    # HTTPS lokal, buat coba passkey dari HP di jaringan yang sama
npm test             # test auth + panggilan backend
```

Isi `.env.local` dulu. Daftar variabelnya ada di `README.md` root.

## Halaman

| Route | Isinya | Buat siapa |
|---|---|---|
| `/` | Beranda: banner + katalog event | Semua |
| `/signup` | Daftar (nama, email, password, NIK) + OTP | Tamu |
| `/login` | Login email + password | Tamu |
| `/dashboard` | Halaman utama setelah login (beda isi buat pembeli dan organizer) | Login |
| `/dashboard/buy` | Pilih event dan kategori, aktivasi dompet, bayar | Pembeli |
| `/dashboard/flash-sale` | Hitung mundur flash sale | Pembeli |
| `/dashboard/orders` | Riwayat pesanan | Pembeli |
| `/dashboard/tickets` | Tiket saya + QR dinamis, jual lagi | Pembeli |
| `/dashboard/resale`, `/dashboard/resale/[id]` | Daftar dan detail tiket resale | Pembeli |
| `/dashboard/admin/events/new` | Bikin event baru | Organizer |
| `/dashboard/organizer/events/[id]` | Statistik satu event | Organizer |
| `/dashboard/verify` | Scanner gerbang (kamera + manual) | Organizer |

## Folder penting

| Folder | Isinya |
|---|---|
| `src/lib/backend.ts` | `backendFetch`, semua panggilan ke backend lewat sini |
| `src/lib/session.ts`, `jwt.ts` | Sesi cookie terenkripsi (`SESSION_SECRET`) |
| `src/lib/passkey.ts` | Bikin passkey dan hitung alamat dompet pakai ZeroDev |
| `src/components/` | Navbar, tombol dompet, komponen UI dasar |
| `tests/` | Test `node --test` |

Panduan tampilan ada di `DESIGN.md` root.
