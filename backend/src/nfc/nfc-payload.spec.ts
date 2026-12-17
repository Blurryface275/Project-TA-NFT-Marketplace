import {
  NFC_HCE_AID,
  NFC_HCE_PAYLOAD_PREFIX,
  buildNfcHceText,
  buildNfcTagText,
  computeNfcHceProof,
  generateHceTagId,
  parseAndVerifyNfcTicketText,
} from './nfc-payload';

describe('nfc-payload HCE & backward compatibility', () => {
  const secret = 'test-nfc-hce-secret';
  const wallet = '0xAbCdEf1234567890abcdef1234567890aBcDeF12';
  const physicalUid = '04:ab-cd 12:34:56:78';

  it('exports expected HCE constants and generates 19-char HCE tag IDs', () => {
    expect(NFC_HCE_PAYLOAD_PREFIX).toBe('NFTIXH1');
    expect(NFC_HCE_AID).toBe('F04E465449583031');

    const hceTagId = generateHceTagId();
    expect(hceTagId).toHaveLength(19);
    expect(hceTagId).toMatch(/^HCE[0-9A-F]{16}$/);
  });

  it('builds and verifies valid NFTIXH1 HCE payload', () => {
    const hceTagId = generateHceTagId();
    const text = buildNfcHceText({
      tokenId: 101,
      ownerWallet: wallet,
      hceTagId,
      secret,
    });

    const parts = text.split('|');
    expect(parts).toHaveLength(5);
    expect(parts[0]).toBe('NFTIXH1');
    expect(parts[1]).toBe('101');
    expect(parts[2]).toBe(wallet.toLowerCase());
    expect(parts[3]).toBe(hceTagId);

    const verified = parseAndVerifyNfcTicketText({
      rawText: text,
      tagUid: '',
      secret,
    });

    expect(verified).toEqual({
      tokenId: 101,
      ownerWallet: wallet.toLowerCase(),
      tagUid: hceTagId,
      proof: computeNfcHceProof({
        tokenId: 101,
        ownerWallet: wallet,
        hceTagId,
        secret,
      }),
      isHce: true,
    });
  });

  it('rejects tampered NFTIXH1 payloads and invalid fields', () => {
    const hceTagId = 'HCE0123456789ABCDEF';
    const validText = buildNfcHceText({
      tokenId: 7,
      ownerWallet: wallet,
      hceTagId,
      secret,
    });
    const parts = validText.split('|');

    // Tampered tokenId
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${parts[0]}|8|${parts[2]}|${parts[3]}|${parts[4]}`,
        tagUid: hceTagId,
        secret,
      }),
    ).toBeNull();

    // Tampered ownerWallet
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${parts[0]}|${parts[1]}|0x0000000000000000000000000000000000000001|${parts[3]}|${parts[4]}`,
        tagUid: hceTagId,
        secret,
      }),
    ).toBeNull();

    // Tampered hceTagId
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${parts[0]}|${parts[1]}|${parts[2]}|HCEFFFFFFFFFFFFFFFF|${parts[4]}`,
        tagUid: hceTagId,
        secret,
      }),
    ).toBeNull();

    // Invalid hceTagId format
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${parts[0]}|${parts[1]}|${parts[2]}|BAD123|${parts[4]}`,
        tagUid: hceTagId,
        secret,
      }),
    ).toBeNull();

    // Wrong secret
    expect(
      parseAndVerifyNfcTicketText({
        rawText: validText,
        tagUid: hceTagId,
        secret: 'wrong-secret',
      }),
    ).toBeNull();

    // Wrong part count
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${parts[0]}|${parts[1]}|${parts[2]}|${parts[3]}`,
        tagUid: hceTagId,
        secret,
      }),
    ).toBeNull();
  });

  it('keeps NFTIX1 physical tag parsing and verification intact', () => {
    const physicalText = buildNfcTagText({
      tokenId: 42,
      ownerWallet: wallet,
      tagUid: physicalUid,
      secret,
    });

    const verified = parseAndVerifyNfcTicketText({
      rawText: physicalText,
      tagUid: physicalUid,
      secret,
    });

    expect(verified).toEqual({
      tokenId: 42,
      ownerWallet: wallet.toLowerCase(),
      tagUid: '04ABCD12345678',
      proof: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    expect(verified?.isHce).toBeUndefined();
  });
});
