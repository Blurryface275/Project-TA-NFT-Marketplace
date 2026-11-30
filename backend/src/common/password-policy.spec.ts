import { checkPassword } from './password-policy';

describe('checkPassword (NIST SP 800-63B-4)', () => {
  it('accepts a 15+ character passphrase with a number and a symbol', () => {
    expect(checkPassword('kopi susu gula aren 2026!')).toBeNull();
    expect(checkPassword('Konser#Surabaya2026')).toBeNull();
  });

  it('requires at least one number and one symbol (space is not a symbol)', () => {
    expect(checkPassword('semuahurufkecilsaja!')).toMatch(/1 angka/);
    expect(checkPassword('kopi susu gula aren 2026')).toMatch(/1 simbol/);
  });

  it('rejects passwords shorter than 15 or longer than 64 characters', () => {
    expect(checkPassword('Password123!')).toMatch(/minimal 15/);
    expect(checkPassword('a'.repeat(30) + 'b'.repeat(35))).toMatch(/maksimal 64/);
  });

  it('rejects passwords over 72 bytes (bcrypt limit) even within 64 characters', () => {
    expect(checkPassword('🎫'.repeat(20))).toMatch(/terlalu panjang/);
  });

  it('rejects common passwords and single repeated characters', () => {
    expect(checkPassword('123456789012345')).toMatch(/terlalu umum/);
    expect(checkPassword('PasswordPassword')).toMatch(/terlalu umum/);
    expect(checkPassword('aaaaaaaaaaaaaaaa')).toMatch(/terlalu umum/);
  });

  it('rejects service name and user context words', () => {
    expect(checkPassword('akun nftix punyaku 2026')).toMatch(/tidak boleh memuat/);
    expect(checkPassword('budisantoso ganteng 99', ['budisantoso'])).toMatch(
      /tidak boleh memuat/,
    );
  });
});
