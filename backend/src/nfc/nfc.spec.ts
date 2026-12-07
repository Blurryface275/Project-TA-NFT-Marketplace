import { EventEmitter } from 'events';
import { BadRequestException } from '@nestjs/common';
import {
  buildNfcTagText,
  decodeLengthPrefixedNfcBuffer,
  encodeLengthPrefixedNfcBuffer,
  normalizeTagUid,
  parseAndVerifyNfcTicketText,
} from './nfc-payload';
import { NfcReaderLike, NfcService } from './nfc.service';

class MockType2Reader extends EventEmitter implements NfcReaderLike {
  name = 'ACS ACR122 0';
  autoProcessing = false;
  private pages = new Map<number, Buffer>();

  async read(
    blockNumber: number,
    length: number,
    blockSize = 4,
  ): Promise<Buffer> {
    const out = Buffer.alloc(length, 0x00);
    const totalPages = Math.ceil(length / blockSize);
    for (let i = 0; i < totalPages; i += 1) {
      const pageBuf =
        this.pages.get(blockNumber + i) ?? Buffer.alloc(blockSize, 0x00);
      pageBuf.copy(out, i * blockSize, 0, Math.min(blockSize, length - i * blockSize));
    }
    return out;
  }

  async write(
    blockNumber: number,
    data: Buffer,
    blockSize = 4,
  ): Promise<void> {
    const totalPages = Math.ceil(data.length / blockSize);
    for (let i = 0; i < totalPages; i += 1) {
      const pageBuf = Buffer.alloc(blockSize, 0x00);
      data.copy(pageBuf, 0, i * blockSize, (i + 1) * blockSize);
      this.pages.set(blockNumber + i, pageBuf);
    }
  }
}

class MockMifareClassicReader extends EventEmitter implements NfcReaderLike {
  name = 'ACS ACR122 Classic 0';
  autoProcessing = false;
  private blocks = new Map<number, Buffer>();
  public authenticatedSectors: number[] = [];

  async authenticate(blockNumber: number): Promise<void> {
    this.authenticatedSectors.push(blockNumber);
  }

  async read(
    blockNumber: number,
    length: number,
    blockSize = 16,
  ): Promise<Buffer> {
    if (blockSize === 4) {
      throw new Error('Type 2 read unsupported on MIFARE Classic');
    }
    return this.blocks.get(blockNumber) ?? Buffer.alloc(length, 0x00);
  }

  async write(
    blockNumber: number,
    data: Buffer,
    blockSize = 16,
  ): Promise<void> {
    if (blockSize === 4) {
      throw new Error('Type 2 write unsupported on MIFARE Classic');
    }
    const buf = Buffer.alloc(blockSize, 0x00);
    data.copy(buf, 0, 0, Math.min(data.length, blockSize));
    this.blocks.set(blockNumber, buf);
  }
}

describe('nfc-payload', () => {
  const secret = 'test-nfc-secret-key';
  const wallet = '0xAbCdEf1234567890abcdef1234567890aBcDeF12';
  const rawUid = '04:ab-cd 12:34:56:78';
  const normalizedUid = '04ABCD12345678';

  it('normalizes tag UID consistently', () => {
    expect(normalizeTagUid(rawUid)).toBe(normalizedUid);
  });

  it('roundtrips buildNfcTagText -> encode -> decode -> parseAndVerifyNfcTicketText', () => {
    const text = buildNfcTagText({
      tokenId: 42,
      ownerWallet: wallet,
      tagUid: rawUid,
      secret,
    });

    const encoded = encodeLengthPrefixedNfcBuffer(text);
    expect(encoded.length % 4).toBe(0);

    const decoded = decodeLengthPrefixedNfcBuffer(encoded);
    expect(decoded).toBe(text);

    const parsed = parseAndVerifyNfcTicketText({
      rawText: decoded!,
      tagUid: normalizedUid,
      secret,
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.tokenId).toBe(42);
    expect(parsed?.ownerWallet).toBe(wallet.toLowerCase());
    expect(parsed?.tagUid).toBe(normalizedUid);
    expect(parsed?.proof).toHaveLength(16);
  });

  it('rejects wrong tagUid, tampered tokenId, tampered ownerWallet, and tampered proof', () => {
    const text = buildNfcTagText({
      tokenId: 42,
      ownerWallet: wallet,
      tagUid: normalizedUid,
      secret,
    });
    const [prefix, tokenId, ownerWallet, proof] = text.split('|');

    expect(
      parseAndVerifyNfcTicketText({
        rawText: text,
        tagUid: '04FFFFFFFFFFFF',
        secret,
      }),
    ).toBeNull();

    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${prefix}|99|${ownerWallet}|${proof}`,
        tagUid: normalizedUid,
        secret,
      }),
    ).toBeNull();

    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${prefix}|${tokenId}|0x0000000000000000000000000000000000000001|${proof}`,
        tagUid: normalizedUid,
        secret,
      }),
    ).toBeNull();

    const tamperedProof = `${proof[0] === 'a' ? 'b' : 'a'}${proof.slice(1)}`;
    expect(
      parseAndVerifyNfcTicketText({
        rawText: `${prefix}|${tokenId}|${ownerWallet}|${tamperedProof}`,
        tagUid: normalizedUid,
        secret,
      }),
    ).toBeNull();
  });

  it('returns null for corrupted or truncated buffers', () => {
    expect(decodeLengthPrefixedNfcBuffer(Buffer.alloc(0))).toBeNull();
    expect(decodeLengthPrefixedNfcBuffer(Buffer.from([0x00]))).toBeNull();
    expect(decodeLengthPrefixedNfcBuffer(Buffer.from([0x00, 0x00, 0x41, 0x42]))).toBeNull();
    expect(decodeLengthPrefixedNfcBuffer(Buffer.from([0x00, 0x20, 0x41, 0x42]))).toBeNull();

    expect(
      parseAndVerifyNfcTicketText({
        rawText: 'BADPREFIX|42|0x0000000000000000000000000000000000000001|0123456789abcdef',
        tagUid: normalizedUid,
        secret,
      }),
    ).toBeNull();
  });
});

describe('NfcService', () => {
  let service: NfcService;

  beforeEach(() => {
    service = new NfcService();
    service.onModuleInit();
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('reports unavailable status when no reader is connected', () => {
    expect(service.getStatus()).toEqual({
      available: false,
      readers: [],
      activeCardUid: null,
    });
  });

  it('throws BadRequestException when writing or reading without a reader', async () => {
    await expect(
      service.writeTicketTag(() => 'NFTIX1|1|0x0000000000000000000000000000000000000001|0123456789abcdef'),
    ).rejects.toThrow(BadRequestException);

    await expect(service.readTicketTag()).rejects.toThrow(BadRequestException);
  });

  it('writes and reads back a length-prefixed ticket payload on Type 2 reader', async () => {
    const reader = new MockType2Reader();
    service.registerReader(reader);
    reader.emit('card', { uid: '04:11:22:33:44:55:66' });

    expect(service.getStatus()).toEqual({
      available: true,
      readers: ['ACS ACR122 0'],
      activeCardUid: '04112233445566',
    });

    const writeRes = await service.writeTicketTag((uid) =>
      buildNfcTagText({
        tokenId: 7,
        ownerWallet: '0x1111111111111111111111111111111111111111',
        tagUid: uid,
        secret: 'sec',
      }),
    );

    expect(writeRes).toEqual({
      tagUid: '04112233445566',
      readerName: 'ACS ACR122 0',
    });

    const readRes = await service.readTicketTag();
    expect(readRes.tagUid).toBe('04112233445566');
    expect(readRes.readerName).toBe('ACS ACR122 0');

    const verified = parseAndVerifyNfcTicketText({
      rawText: readRes.rawText,
      tagUid: readRes.tagUid,
      secret: 'sec',
    });
    expect(verified?.tokenId).toBe(7);

    reader.emit('card.off');
    expect(service.getStatus().activeCardUid).toBeNull();
  });

  it('falls back to MIFARE Classic block read/write across sectors 1 and 2', async () => {
    const reader = new MockMifareClassicReader();
    service.registerReader(reader);
    reader.emit('card', { uid: 'aa:bb:cc:dd', type: 'TAG_ISO_14443_3' });

    const writeRes = await service.writeTicketTag((uid) =>
      buildNfcTagText({
        tokenId: 108,
        ownerWallet: '0x2222222222222222222222222222222222222222',
        tagUid: uid,
        secret: 'sec-classic',
      }),
    );

    expect(writeRes.tagUid).toBe('AABBCCDD');
    expect(reader.authenticatedSectors).toContain(4);
    expect(reader.authenticatedSectors).toContain(8);

    const readRes = await service.readTicketTag();
    const verified = parseAndVerifyNfcTicketText({
      rawText: readRes.rawText,
      tagUid: readRes.tagUid,
      secret: 'sec-classic',
    });
    expect(verified?.tokenId).toBe(108);
  });
});
