import { EventEmitter } from 'events';
import {
  NFC_HCE_AID,
  buildNfcHceText,
  buildNfcTagText,
  encodeLengthPrefixedNfcBuffer,
  generateHceTagId,
} from './nfc-payload';
import { NfcReaderLike, NfcService } from './nfc.service';

class MockHceCapableReader extends EventEmitter implements NfcReaderLike {
  name = 'ACS ACR122 HCE 0';
  autoProcessing = false;
  public lastApdu: Buffer | null = null;
  public pages = new Map<number, Buffer>();
  public transmitImpl?: (data: Buffer, maxResponseLength: number) => Promise<Buffer>;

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
      pageBuf.copy(
        out,
        i * blockSize,
        0,
        Math.min(blockSize, length - i * blockSize),
      );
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

  async transmit(data: Buffer, maxResponseLength: number): Promise<Buffer> {
    this.lastApdu = data;
    if (!this.transmitImpl) {
      return Buffer.from([0x6a, 0x82]);
    }
    return this.transmitImpl(data, maxResponseLength);
  }
}

describe('NfcService HCE APDU support', () => {
  const secret = 'test-nfc-service-secret';
  const wallet = '0x1111111111111111111111111111111111111111';

  it('reads HCE ticket via SELECT AID APDU even when card.uid is empty', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);

    const hceTagId = generateHceTagId();
    const hceText = buildNfcHceText({
      tokenId: 55,
      ownerWallet: wallet,
      hceTagId,
      secret,
    });

    reader.transmitImpl = async () =>
      Buffer.concat([Buffer.from(hceText, 'utf8'), Buffer.from([0x90, 0x00])]);

    reader.emit('card', { uid: '' });

    const result = await service.readTicketTag(1000);
    expect(reader.lastApdu?.toString('hex').toUpperCase()).toBe(
      `00A4040008${NFC_HCE_AID}00`,
    );
    expect(result).toEqual({
      tagUid: hceTagId,
      rawText: hceText,
      readerName: reader.name,
    });

    service.onModuleDestroy();
  });

  it('falls back to physical tag read when transmit returns 6A 82', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);

    const physicalUid = '04AABBCC112233';
    const physicalText = buildNfcTagText({
      tokenId: 12,
      ownerWallet: wallet,
      tagUid: physicalUid,
      secret,
    });
    await reader.write(4, encodeLengthPrefixedNfcBuffer(physicalText), 4);

    reader.transmitImpl = async () => Buffer.from([0x6a, 0x82]);
    reader.emit('card', { uid: physicalUid });

    const result = await service.readTicketTag(1000);
    expect(result).toEqual({
      tagUid: physicalUid,
      rawText: physicalText,
      readerName: reader.name,
    });

    service.onModuleDestroy();
  });

  it('falls back to physical tag read when transmit throws an error', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);

    const physicalUid = '04DDEEFF445566';
    const physicalText = buildNfcTagText({
      tokenId: 99,
      ownerWallet: wallet,
      tagUid: physicalUid,
      secret,
    });
    await reader.write(4, encodeLengthPrefixedNfcBuffer(physicalText), 4);

    reader.transmitImpl = async () => {
      throw new Error('APDU transmit unsupported');
    };
    reader.emit('card', { uid: physicalUid });

    const result = await service.readTicketTag(1000);
    expect(result).toEqual({
      tagUid: physicalUid,
      rawText: physicalText,
      readerName: reader.name,
    });

    service.onModuleDestroy();
  });
});
