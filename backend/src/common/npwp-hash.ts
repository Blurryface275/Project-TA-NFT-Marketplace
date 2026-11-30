import { InternalServerErrorException } from '@nestjs/common';
import { createHmac } from 'crypto';

// NPWP 15 digit format lama → 16 digit format baru (DJP: badan = "0" + 15 digit lama),
// supaya satu badan tidak bisa mendaftar dua kali memakai format yang berbeda.
export function normalizeNpwp(npwp: string): string {
  return npwp.length === 15 ? `0${npwp}` : npwp;
}

// Hash NPWP = HMAC-SHA256(NPWP_HASH_PEPPER, NPWP 16 digit).
// Pepper sengaja dibedakan dari NIK_HASH_PEPPER (domain separation): sejak 2024 NPWP orang
// pribadi = NIK, tetapi hash NPWP organizer tidak bisa dikaitkan dengan hash NIK pembeli.
export function hashNpwp(npwp: string, pepper: string | undefined): `0x${string}` {
  if (!pepper || pepper.length < 32) {
    throw new InternalServerErrorException(
      'NPWP_HASH_PEPPER belum dikonfigurasi di backend/.env (minimal 32 karakter acak)',
    );
  }
  return `0x${createHmac('sha256', pepper).update(normalizeNpwp(npwp)).digest('hex')}`;
}
