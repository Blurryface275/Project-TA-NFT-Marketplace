import * as crypto from 'crypto';

export const NFC_HCE_PAYLOAD_PREFIX = 'NFTIXH1';
export const NFC_HCE_AID = 'F04E465449583031';

export interface NfcTicketPayload {
  tokenId: number;
  ownerWallet: string;
  tagUid: string;
  proof: string;
  isHce?: boolean;
}

export function normalizeTagUid(uid: string): string {
  return uid.trim().replace(/[:\-\s]/g, '').toUpperCase();
}

export function generateHceTagId(): string {
  return 'HCE' + crypto.randomBytes(8).toString('hex').toUpperCase();
}

export function computeNfcHceProof(params: {
  tokenId: number;
  ownerWallet: string;
  hceTagId: string;
  secret: string;
}): string {
  const message = `HCE:${params.tokenId}:${params.ownerWallet.toLowerCase()}:${normalizeTagUid(params.hceTagId)}`;
  return crypto
    .createHmac('sha256', params.secret)
    .update(message)
    .digest('hex')
    .slice(0, 16);
}

export function buildNfcHceText(params: {
  tokenId: number;
  ownerWallet: string;
  hceTagId: string;
  secret: string;
}): string {
  const proof = computeNfcHceProof(params);
  return `${NFC_HCE_PAYLOAD_PREFIX}|${params.tokenId}|${params.ownerWallet.toLowerCase()}|${normalizeTagUid(params.hceTagId)}|${proof}`;
}

function parsePositiveTokenId(tokenIdStr: string): number | null {
  if (!/^\d+$/.test(tokenIdStr)) {
    return null;
  }
  const tokenId = Number(tokenIdStr);
  return Number.isSafeInteger(tokenId) && tokenId > 0 ? tokenId : null;
}

function verifyProofTimingSafe(expectedProof: string, proofRaw: string): boolean {
  const actualBuf = Buffer.from(proofRaw.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedProof.toLowerCase(), 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function parseAndVerifyNfcTicketText(params: {
  rawText: string;
  secret: string;
}): NfcTicketPayload | null {
  const parts = params.rawText.split('|');
  if (parts.length !== 5) {
    return null;
  }

  const [prefix, tokenIdStr, ownerWalletRaw, hceTagIdRaw, proofRaw] = parts;
  if (prefix !== NFC_HCE_PAYLOAD_PREFIX) {
    return null;
  }

  const tokenId = parsePositiveTokenId(tokenIdStr);
  if (!tokenId) {
    return null;
  }

  if (
    !/^0x[0-9a-fA-F]{40}$/.test(ownerWalletRaw) ||
    !/^HCE[0-9A-F]{16}$/i.test(hceTagIdRaw) ||
    !/^[0-9a-fA-F]{16}$/.test(proofRaw)
  ) {
    return null;
  }

  const ownerWallet = ownerWalletRaw.toLowerCase();
  const hceTagId = normalizeTagUid(hceTagIdRaw);
  const expectedProof = computeNfcHceProof({
    tokenId,
    ownerWallet,
    hceTagId,
    secret: params.secret,
  });

  if (!verifyProofTimingSafe(expectedProof, proofRaw)) {
    return null;
  }

  return {
    tokenId,
    ownerWallet,
    tagUid: hceTagId,
    proof: proofRaw.toLowerCase(),
    isHce: true,
  };
}
