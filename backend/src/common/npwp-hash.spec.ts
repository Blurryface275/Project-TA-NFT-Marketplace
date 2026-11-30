import { hashNik } from './nik-hash';
import { hashNpwp, normalizeNpwp } from './npwp-hash';

const nikPepper = 'nik-pepper-0123456789abcdef0123456789abcdef';
const npwpPepper = 'npwp-pepper-0123456789abcdef0123456789abcdef';

describe('hashNpwp', () => {
  it('treats the 15-digit old format and its 16-digit form as the same NPWP', () => {
    expect(normalizeNpwp('123456789012345')).toBe('0123456789012345');
    expect(hashNpwp('123456789012345', npwpPepper)).toBe(
      hashNpwp('0123456789012345', npwpPepper),
    );
  });

  it('gives a different hash than hashNik for the same 16 digits (domain separation)', () => {
    const digits = '3578012345670001';
    expect(hashNpwp(digits, npwpPepper)).not.toBe(hashNik(digits, nikPepper));
    expect(hashNpwp(digits, npwpPepper)).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('refuses to hash without a pepper of at least 32 characters', () => {
    expect(() => hashNpwp('0123456789012345', undefined)).toThrow(/NPWP_HASH_PEPPER/);
    expect(() => hashNpwp('0123456789012345', 'pendek')).toThrow(/NPWP_HASH_PEPPER/);
  });
});
