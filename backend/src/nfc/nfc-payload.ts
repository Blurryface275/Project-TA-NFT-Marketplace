import * as crypto from 'crypto';

export const NFC_PAYLOAD_PREFIX = 'NFTIX1';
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

export function computeNfcProof(params: {
  tokenId: number;
  ownerWallet: string;
  tagUid: string;
  secret: string;
}): string {
  const message = `${params.tokenId}:${params.ownerWallet.toLowerCase()}:${normalizeTagUid(params.tagUid)}`;
  return crypto
    .createHmac('sha256', params.secret)
    .update(message)
    .digest('hex')
    .slice(0, 16);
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

export function buildNfcTagText(params: {
  tokenId: number;
  ownerWallet: string;
  tagUid: string;
  secret: string;
}): string {
  const proof = computeNfcProof(params);
  return `${NFC_PAYLOAD_PREFIX}|${params.tokenId}|${params.ownerWallet.toLowerCase()}|${proof}`;
}

export function encodeLengthPrefixedNfcBuffer(text: string): Buffer {
  const textBytes = Buffer.from(text, 'utf8');
  if (textBytes.length > 0xffff) {
    throw new Error('NFC payload exceeds maximum 2-byte length header');
  }
  const totalPaddedLength = Math.ceil((2 + textBytes.length) / 4) * 4;
  const buf = Buffer.alloc(totalPaddedLength, 0x00);
  buf.writeUInt16BE(textBytes.length, 0);
  textBytes.copy(buf, 2);
  return buf;
}

export function decodeLengthPrefixedNfcBuffer(buf: Buffer): string | null {
  if (!buf || buf.length < 2) {
    return null;
  }
  const len = buf.readUInt16BE(0);
  if (len <= 0 || 2 + len > buf.length) {
    return null;
  }
  return buf.subarray(2, 2 + len).toString('utf8');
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
  tagUid: string;
  secret: string;
}): NfcTicketPayload | null {
  if (params.rawText.startsWith(`${NFC_HCE_PAYLOAD_PREFIX}|`)) {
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

  const parts = params.rawText.split('|');
  if (parts.length !== 4) {
    return null;
  }

  const [prefix, tokenIdStr, ownerWalletRaw, proofRaw] = parts;
  if (prefix !== NFC_PAYLOAD_PREFIX) {
    return null;
  }

  const tokenId = parsePositiveTokenId(tokenIdStr);
  if (!tokenId) {
    return null;
  }

  if (
    !/^0x[0-9a-fA-F]{40}$/.test(ownerWalletRaw) ||
    !/^[0-9a-fA-F]{16}$/.test(proofRaw)
  ) {
    return null;
  }

  const ownerWallet = ownerWalletRaw.toLowerCase();
  const normalizedUid = normalizeTagUid(params.tagUid);
  if (!normalizedUid) {
    return null;
  }

  const expectedProof = computeNfcProof({
    tokenId,
    ownerWallet,
    tagUid: normalizedUid,
    secret: params.secret,
  });

  if (!verifyProofTimingSafe(expectedProof, proofRaw)) {
    return null;
  }

  return {
    tokenId,
    ownerWallet,
    tagUid: normalizedUid,
    proof: proofRaw.toLowerCase(),
  };
}
