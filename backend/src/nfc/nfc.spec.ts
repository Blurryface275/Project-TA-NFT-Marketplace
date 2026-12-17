import { BadRequestException } from '@nestjs/common';
import { normalizeTagUid } from './nfc-payload';
import { NfcService } from './nfc.service';

describe('nfc-payload', () => {
  it('normalizes tag UID consistently', () => {
    expect(normalizeTagUid('04:ab-cd 12:34:56:78')).toBe('04ABCD12345678');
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

  it('throws BadRequestException when reading without a reader', async () => {
    await expect(service.readTicketTag()).rejects.toThrow(BadRequestException);
  });
});
