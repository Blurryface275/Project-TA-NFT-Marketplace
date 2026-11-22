import { InternalServerErrorException } from '@nestjs/common';
import { keccak256, stringToBytes } from 'viem';
import { hashNik } from './nik-hash';

describe('hashNik', () => {
  const nik = '3578012345670001';
  const pepperA = 'a'.repeat(32);
  const pepperB = 'b'.repeat(32);

  it('returns a deterministic bytes32 hex that differs from plain keccak256(NIK)', () => {
    const h = hashNik(nik, pepperA);
    expect(h).toMatch(/^0x[0-9a-f]{64}$/);
    expect(hashNik(nik, pepperA)).toBe(h);
    expect(h).not.toBe(keccak256(stringToBytes(nik)));
  });

  it('gives a different hash for a different pepper, so the hash cannot be recomputed without the secret', () => {
    expect(hashNik(nik, pepperA)).not.toBe(hashNik(nik, pepperB));
  });

  it('refuses to hash when the pepper is missing or shorter than 32 characters', () => {
    expect(() => hashNik(nik, undefined)).toThrow(InternalServerErrorException);
    expect(() => hashNik(nik, 'short')).toThrow(InternalServerErrorException);
  });
});
