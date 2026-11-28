# DESIGN.md — Panduan Tampilan

Patokan tampilan frontend. Kalau mau bikin halaman atau komponen baru, ikutin ini biar semua halaman kerasa satu keluarga.

Gayanya: **e-commerce yang bersih dan hangat**, kayak situs tiket biasa (tiket.com dkk). Pengguna awam harus ngerasa lagi beli tiket, bukan lagi main kripto.

## Yang dihindari

- Gradasi ungu / indigo gelap, efek neon, latar dark mode klise.
- Font aneh atau "artsy" (Syne, Space Mono, gaya brutalist) dan garis hitam tebal.
- Kotak putih polos tanpa konteks yang kerasa kayak template mentah.
- Istilah kripto mentah di UI: "mint", "gas", "ERC-721", alamat `0x...` panjang, "smart contract". Kalau terpaksa muncul, kasih penjelasan sehari-hari atau singkat alamatnya.

## Yang dipakai

- **Banner gambar** di atas tiap kartu event/tiket, biar ada identitas acaranya.
- **Metafora tiket fisik:** garis sobekan putus-putus dengan cekungan setengah lingkaran di pinggir.
- **Harga format rupiah lokal** yang jelas, misalnya `Rp 1.500.000`, tebal, tanpa kotak latar norak.
- **Pesan di halaman**, bukan `alert()` browser. Sukses / error ditampilin sebagai kotak pesan di dekat tombolnya.
- **Bahasa Indonesia** di semua teks UI.

## Warna

Sumber kebenarannya `frontend/src/app/globals.css` dan `frontend/src/app/layout.tsx`.

| Peran | Nilai | Dipakai buat |
|---|---|---|
| Latar halaman | `#FAF9F6` | Background `body` (putih hangat) |
| Kartu | `#FFFFFF` | Latar kartu dan form |
| Teks utama | `#171717` / `#0F172A` | Judul, isi input |
| Teks pendukung | `#64748B` | Subjudul, keterangan |
| Garis | `#E2E8F0` | Border tipis kartu dan input |
| Brand (coral) | `#FF5A36` | Tombol utama, link aktif, ring fokus, seleksi teks |
| Brand hover | `#F04824` | Hover tombol utama |
| Aksen lembut | `#FFF5F2` | Latar aksen tipis bernuansa coral |
| Sekunder (teal) | `#F0FDFA` / `#0D9488` | Badge atau info sekunder |
| Error | `#EF4444` | Pesan dan state gagal |

Status:

| Status | Latar | Border | Teks |
|---|---|---|---|
| Sukses | `bg-emerald-50` | `border-emerald-100` | `text-emerald-800` |
| Error | `bg-rose-50` | `border-rose-100` | `text-rose-600` |

## Huruf

Font utama **Plus Jakarta Sans** (dimuat lewat `next/font/google`), cadangannya Geist lalu sans-serif sistem. Geist Mono buat angka atau kode yang perlu rata (timer, nomor tiket).

- Judul kartu: `text-xl`–`text-2xl`, `font-bold`, `tracking-tight`
- Label form: `text-xs`, `font-medium`
- Keterangan: `text-xs`, warna teks pendukung
- Tombol: `text-xs`–`text-sm`, `font-bold`, teks putih

## Bentuk komponen

- **Radius dasar** `0.625rem`. Kartu besar `rounded-2xl`–`rounded-3xl`, input dan tombol `rounded-xl`–`rounded-2xl`.
- **Border** selalu tipis (1px), jangan tebal.
- **Input:** tinggi minimal 44px (enak disentuh), fokus pakai ring coral 1px.
- **Tombol utama:** latar `#FF5A36`, tinggi sekitar 46px, `active:scale-[0.98]` biar kerasa ditekan.
- **Ikon:** `lucide-react`.
- Komponen dasar ada di `frontend/src/components/ui/` (pola shadcn) dan `frontend/src/components/base/`.

## Aksesibilitas

- Input yang error pakai `aria-invalid` dan `aria-describedby` ke pesan errornya.
- Pengumuman buat screen reader pakai `aria-live="polite"`.
- `autoComplete` yang benar (`email`, `current-password`, `new-password`, `one-time-code`).
- Input OTP dan NIK pakai `inputMode="numeric"` biar keyboard angka langsung muncul di HP.
- Dialog (misalnya popup tiket terjual) pakai `role="dialog"` dan `aria-modal`.
