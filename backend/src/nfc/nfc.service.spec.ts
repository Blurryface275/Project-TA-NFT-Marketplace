import { EventEmitter } from 'events';
import {
  NFC_HCE_AID,
  buildNfcHceText,
  generateHceTagId,
} from './nfc-payload';
import { NfcReaderLike, NfcService } from './nfc.service';

class MockHceCapableReader extends EventEmitter implements NfcReaderLike {
  name = 'ACS ACR122 HCE 0';
  autoProcessing = false;
  public lastApdu: Buffer | null = null;
  public transmitImpl?: (data: Buffer, maxResponseLength: number) => Promise<Buffer>;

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

  // Event 'card' tanpa uid = perilaku asli nfc-pcsc saat autoProcessing false
  it('reads the UID itself, then reads the ticket from a phone', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);
    expect(reader.autoProcessing).toBe(false);

    const hceTagId = generateHceTagId();
    const hceText = buildNfcHceText({
      tokenId: 55,
      ownerWallet: wallet,
      hceTagId,
      secret,
    });
    reader.transmitImpl = async (data) =>
      data[0] === 0xff
        ? Buffer.from('08A1B2C39000', 'hex')
        : Buffer.concat([Buffer.from(hceText), Buffer.from([0x90, 0x00])]);

    const pending = service.readTicketTag(1000);
    reader.emit('card', { type: 'TAG_ISO_14443_4' });

    await expect(pending).resolves.toEqual({
      tagUid: hceTagId,
      rawText: hceText,
      readerName: reader.name,
    });
    expect(service.getStatus().activeCardUid).toBe('08A1B2C3');
    service.onModuleDestroy();
  });

  it('rejects a card that is not a phone with an active ticket', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);
    reader.transmitImpl = async () => Buffer.from([0x6a, 0x82]);
    reader.emit('card', { uid: '04AABBCC112233' });

    await expect(service.readTicketTag(1000)).rejects.toThrow(
      'bukan HP dengan tiket NFTix aktif',
    );
    service.onModuleDestroy();
  });

  it('ignores a card removed while its UID is being read', async () => {
    const service = new NfcService();
    const reader = new MockHceCapableReader();
    service.registerReader(reader);
    reader.transmitImpl = async () => Buffer.from('04AABBCC1122339000', 'hex');

    reader.emit('card', { type: 'TAG_ISO_14443_3' });
    reader.emit('card.off');
    await new Promise((resolve) => setImmediate(resolve));

    expect(service.getStatus().activeCardUid).toBeNull();
    service.onModuleDestroy();
  });
});
