import { InternalServerErrorException } from '@nestjs/common';
import { createHmac } from 'crypto';

// Hash NIK = HMAC-SHA256(pepper, NIK) -> bytes32 untuk `userIdentities` on-chain.
// NIK hanya 16 digit dengan pola tebakan (kode wilayah + tanggal lahir), jadi hash polos
// seperti keccak256(NIK) bisa dibalik dengan brute force. Tanpa pepper rahasia server,
// penyerang yang membaca hash di Sepolia tidak bisa menghitung ulang kandidat NIK.
export function hashNik(nik: string, pepper: string | undefined): `0x${string}` {
  if (!pepper || pepper.length < 32) {
    throw new InternalServerErrorException(
      'NIK_HASH_PEPPER belum dikonfigurasi di backend/.env (minimal 32 karakter acak)',
    );
  }
  return `0x${createHmac('sha256', pepper).update(nik).digest('hex')}`;
}
