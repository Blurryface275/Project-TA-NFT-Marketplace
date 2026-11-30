import { z } from "zod";

// Skema validasi formulir pendaftaran (Sign Up) menggunakan Zod
export const SignUpFormSchema = z.object({
  // Validasi Nama: Wajib berupa teks dan minimal 2 karakter
  name: z
    .string()
    .min(2, { message: "Name minimal 2 characters" })
    .trim(),

  // Validasi Email: Memastikan format alamat email valid
  email: z
    .string()
    .email({ message: "Please enter a valid email." })
    .trim(),

  // Validasi NIK: Wajib 16 digit angka sesuai KTP fisik (UU PDP Compliance)
  nik: z
    .string()
    .length(16, { message: "NIK wajib terdiri dari 16 digit angka sesuai KTP" })
    .regex(/^\d+$/, { message: "NIK hanya boleh berisi karakter angka" })
    .trim(),

  // Validasi Password (NIST SP 800-63B-4): 15–64 karakter, spasi boleh dan tidak di-trim.
  // Tambahan keputusan proyek: wajib 1 angka dan 1 simbol. Cek daftar password umum dilakukan di backend.
  password: z
    .string()
    .min(15, { message: "Password minimal 15 karakter" })
    .max(64, { message: "Password maksimal 64 karakter" })
    .regex(/\p{N}/u, { message: "Password wajib memuat minimal 1 angka" })
    .regex(/[^\p{L}\p{N}\s]/u, { message: "Password wajib memuat minimal 1 simbol" }),
});

// Akun penyelenggara: tanpa NIK (diverifikasi lewat NPWP saat pengajuan organizer)
export const OrganizerSignUpFormSchema = SignUpFormSchema.omit({ nik: true });

// Tipe data state kembalian dari Server Action ke UI (useActionState)
export type FormState =
  | {
      // Objek penampung pesan kesalahan validasi per field input
      errors?: {
        name?: string[]; // Array string: Menampung daftar pesan error untuk field name
        email?: string[]; // Array string: Menampung daftar pesan error untuk field email
        nik?: string[]; // Array string: Menampung daftar pesan error untuk field nik KTP
        password?: string[]; // Array string: Menampung lebih dari 1 pesan error jika password melanggar beberapa aturan sekaligus
      };
      message?: string; // Pesan status umum/global (misal: "Pendaftaran gagal" atau pesan sistem)
      success?: boolean; // success/gagal mengirim
      step?: string;
      email?: string;
    }
  | undefined; // Nilai awal (initial state) sebelum pengguna pertama kali menekan tombol submit
