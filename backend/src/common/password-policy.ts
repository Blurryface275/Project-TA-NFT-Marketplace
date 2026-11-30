// Aturan password mengikuti NIST SP 800-63B-4 bagian 3.1.1.2:
// - minimal 15 karakter karena password jadi satu-satunya faktor login
// - maksimal 64 karakter
// - wajib dicek ke daftar password umum dan kata yang terkait konteks layanan
// Tambahan keputusan proyek (menyimpang dari NIST yang melarang aturan komposisi):
// - wajib memuat minimal 1 angka dan 1 simbol
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 64;
// bcrypt cuma membaca 72 byte pertama (OWASP Password Storage Cheat Sheet)
export const PASSWORD_MAX_BYTES = 72;

// shortcut: daftar kecil password umum yang panjangnya >= 15, ganti ke daftar lengkap (mis. SecLists / Have I Been Pwned) kalau sistem dipakai publik
const COMMON_PASSWORDS = new Set([
  '123456789012345',
  '1234567890123456',
  '12345678901234567890',
  '098765432109876',
  'qwertyuiopasdfgh',
  'qwertyuiopasdfghjkl',
  'qwertyuiop123456',
  'qwerty1234567890',
  'asdfghjklzxcvbnm',
  '1q2w3e4r5t6y7u8i',
  'passwordpassword',
  'password12345678',
  'password1234567',
  'iloveyouiloveyou',
  'abcdefghijklmnop',
  'abcdefghijklmnopqrstuvwxyz',
  'letmeinletmein1',
]);

// Kata yang terkait layanan ini (NIST: "context-specific words")
const SERVICE_WORDS = ['nftix', 'tiketnft', 'nftticket'];

/**
 * Mengembalikan alasan penolakan, atau null kalau password boleh dipakai.
 * `contextWords` diisi data milik pengguna sendiri (nama, bagian depan email).
 */
export function checkPassword(
  password: string,
  contextWords: string[] = [],
): string | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return `Password minimal ${PASSWORD_MIN_LENGTH} karakter`;
  }
  if ([...password].length > PASSWORD_MAX_LENGTH) {
    return `Password maksimal ${PASSWORD_MAX_LENGTH} karakter`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return 'Password terlalu panjang. Kurangi karakter khusus atau emoji';
  }

  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(lower)) {
    return 'Password ini terlalu umum dan mudah ditebak. Gunakan password lain';
  }

  const words = [...SERVICE_WORDS, ...contextWords]
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 4);
  if (words.some((w) => lower.includes(w))) {
    return 'Password tidak boleh memuat nama, email, atau nama layanan';
  }

  if (!/\p{N}/u.test(password)) {
    return 'Password wajib memuat minimal 1 angka';
  }
  // Simbol = karakter selain huruf, angka, dan spasi
  if (!/[^\p{L}\p{N}\s]/u.test(password)) {
    return 'Password wajib memuat minimal 1 simbol';
  }

  return null;
}
