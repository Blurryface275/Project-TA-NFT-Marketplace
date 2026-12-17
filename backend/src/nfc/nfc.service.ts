import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  NFC_HCE_AID,
  NFC_HCE_PAYLOAD_PREFIX,
  decodeLengthPrefixedNfcBuffer,
  encodeLengthPrefixedNfcBuffer,
  normalizeTagUid,
} from './nfc-payload';

export interface NfcCardLike {
  uid?: string;
  type?: string;
  atr?: Buffer;
}

export interface NfcReaderLike {
  name: string;
  autoProcessing?: boolean;
  on(event: string, listener: (...args: any[]) => void): this;
  read(blockNumber: number, length: number, blockSize?: number): Promise<Buffer>;
  write(blockNumber: number, data: Buffer, blockSize?: number): Promise<void>;
  authenticate?(
    blockNumber: number,
    keyType: number,
    key: string | Buffer,
  ): Promise<void>;
  transmit?(data: Buffer, maxResponseLength: number): Promise<Buffer>;
}

interface NfcInstanceLike {
  on(event: string, listener: (...args: any[]) => void): this;
  close?: () => void;
}

export interface NfcTapTarget {
  uid: string;
  readerName: string;
  reader: NfcReaderLike;
  card: NfcCardLike;
}

interface TapWaiter {
  resolve: (tap: NfcTapTarget) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const MIFARE_KEY_TYPE_A = 0x60;
const MIFARE_KEY_TYPE_B = 0x61;
const MIFARE_DEFAULT_KEY = 'ffffffffffff';
const MIFARE_DATA_BLOCKS = [4, 5, 6, 8, 9, 10] as const;
const MIFARE_BLOCK_SIZE = 16;
const MAX_TYPE2_PAYLOAD_BYTES = 512;
const MAX_MIFARE_PAYLOAD_BYTES = MIFARE_DATA_BLOCKS.length * MIFARE_BLOCK_SIZE - 2;

@Injectable()
export class NfcService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NfcService.name);
  private nfc: NfcInstanceLike | null = null;
  private readonly readers = new Map<string, NfcReaderLike>();
  private readonly activeCards = new Map<string, NfcTapTarget>();
  private readonly tapWaiters: TapWaiter[] = [];
  private lastReinitAt = 0;
  private reinitPromise: Promise<void> | null = null;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    this.initPcscContext();
  }

  private initPcscContext(): void {
    try {
      // Lazy-require nfc-pcsc so unit/e2e tests never open native PC/SC handles.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { NFC } = require('nfc-pcsc') as { NFC: new () => NfcInstanceLike };
      const instance = new NFC();
      this.nfc = instance;

      instance.on('reader', (reader: NfcReaderLike) => {
        this.registerReader(reader);
      });

      instance.on('error', (err: Error) => {
        this.logger.warn(`PC/SC NFC error: ${err?.message ?? String(err)}`);
      });
    } catch (err) {
      this.logger.warn(
        `Inisialisasi PC/SC NFC dilewati: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.nfc = null;
    }
  }

  async ensureReaders(): Promise<void> {
    if (this.readers.size > 0 || process.env.NODE_ENV === 'test') {
      return;
    }
    if (this.reinitPromise) {
      return this.reinitPromise;
    }
    if (Date.now() - this.lastReinitAt < 1000) {
      return;
    }

    this.lastReinitAt = Date.now();
    this.reinitPromise = (async () => {
      this.activeCards.clear();
      this.readers.clear();
      try {
        this.nfc?.close?.();
      } catch {}
      this.nfc = null;

      this.initPcscContext();

      // Beri waktu PC/SC Windows (SCardSvr) bangun & mendaftarkan reader USB.
      const deadline = Date.now() + 400;
      while (this.readers.size === 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
    })().finally(() => {
      this.reinitPromise = null;
    });

    return this.reinitPromise;
  }

  onModuleDestroy(): void {
    while (this.tapWaiters.length > 0) {
      const waiter = this.tapWaiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.reject(new BadRequestException('Layanan NFC dimatikan.'));
      }
    }

    this.activeCards.clear();
    this.readers.clear();

    try {
      this.nfc?.close?.();
    } catch (err) {
      this.logger.warn(
        `Gagal menutup PC/SC NFC: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.nfc = null;
    }
  }

  registerReader(reader: NfcReaderLike): void {
    // Mode otomatis nfc-pcsc menolak HP (ISO 14443-4) sebelum event 'card', jadi UID dibaca sendiri.
    reader.autoProcessing = false;
    let presentCard: NfcCardLike | null = null;
    this.readers.set(reader.name, reader);
    this.logger.log(`Reader NFC terdeteksi: ${reader.name}`);

    const registerTap = (card: NfcCardLike, uid: string) => {
      const tap: NfcTapTarget = {
        uid,
        readerName: reader.name,
        reader,
        card: { ...card, uid },
      };
      this.activeCards.set(reader.name, tap);

      while (this.tapWaiters.length > 0) {
        const waiter = this.tapWaiters.shift();
        if (waiter) {
          clearTimeout(waiter.timer);
          waiter.resolve(tap);
        }
      }
    };

    reader.on('card', (card: NfcCardLike) => {
      presentCard = card;
      if (card?.uid !== undefined) {
        registerTap(card, normalizeTagUid(card.uid));
        return;
      }
      void this.readCardUid(reader).then((uid) => {
        // Kartu bisa sudah diangkat selama UID dibaca
        if (presentCard === card) registerTap(card, uid);
      });
    });

    reader.on('card.off', () => {
      presentCard = null;
      this.activeCards.delete(reader.name);
    });

    reader.on('error', (err: Error) => {
      this.logger.warn(
        `Reader NFC ${reader.name} error: ${err?.message ?? String(err)}`,
      );
    });

    reader.on('end', () => {
      presentCard = null;
      this.activeCards.delete(reader.name);
      this.readers.delete(reader.name);
      this.logger.log(`Reader NFC dilepas: ${reader.name}`);
    });
  }

  // UID kosong tetap diteruskan: tiket di HP (HCE) tidak memerlukan UID fisik.
  private async readCardUid(reader: NfcReaderLike): Promise<string> {
    try {
      const response = await reader.transmit!(
        Buffer.from('FFCA000000', 'hex'),
        12,
      );
      if (response.length > 2 && response.readUInt16BE(response.length - 2) === 0x9000) {
        return normalizeTagUid(response.subarray(0, -2).toString('hex'));
      }
      this.logger.warn(`UID kartu di ${reader.name} tidak terbaca.`);
    } catch (err) {
      this.logger.warn(
        `Gagal membaca UID kartu di ${reader.name}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return '';
  }

  getStatus(): {
    available: boolean;
    readers: string[];
    activeCardUid: string | null;
  } {
    const firstActiveCard = this.activeCards.values().next().value as
      | NfcTapTarget
      | undefined;
    return {
      available: this.readers.size > 0,
      readers: Array.from(this.readers.keys()),
      activeCardUid: firstActiveCard?.uid ? firstActiveCard.uid : null,
    };
  }

  async writeTicketTag(
    buildTextForUid: (tagUid: string) => string,
    timeoutMs = 15000,
  ): Promise<{ tagUid: string; readerName: string }> {
    const tap = await this.getTargetTap(timeoutMs);
    if (!tap.uid) {
      throw new BadRequestException('UID kartu NFC tidak terbaca.');
    }

    const expectedText = buildTextForUid(tap.uid);
    const encodedBuffer = encodeLengthPrefixedNfcBuffer(expectedText);

    await this.writeTagBytes(tap.reader, tap.card, encodedBuffer);

    const readBackBuffer = await this.readTagBytes(tap.reader, tap.card);
    const decodedText = decodeLengthPrefixedNfcBuffer(readBackBuffer);
    if (decodedText !== expectedText) {
      throw new BadRequestException(
        'Verifikasi baca-ulang kartu NFC gagal: payload tidak sesuai.',
      );
    }

    return {
      tagUid: tap.uid,
      readerName: tap.readerName,
    };
  }

  async tryReadHcePayload(
    reader: NfcReaderLike,
  ): Promise<{ tagUid: string; rawText: string } | null> {
    if (typeof reader.transmit !== 'function') {
      return null;
    }

    const selectApdu = Buffer.from(`00A4040008${NFC_HCE_AID}00`, 'hex');
    try {
      const response = await reader.transmit(selectApdu, 256);
      if (!response || response.length < 2) {
        return null;
      }

      const sw1 = response[response.length - 2];
      const sw2 = response[response.length - 1];
      if (sw1 !== 0x90 || sw2 !== 0x00) {
        return null;
      }

      const rawText = response.subarray(0, response.length - 2).toString('utf8');
      if (!rawText.startsWith(`${NFC_HCE_PAYLOAD_PREFIX}|`)) {
        return null;
      }

      const parts = rawText.split('|');
      const hceTagId = parts[3];
      if (!hceTagId || !/^HCE[0-9A-F]{16}$/i.test(hceTagId)) {
        return null;
      }

      return {
        tagUid: normalizeTagUid(hceTagId),
        rawText,
      };
    } catch {
      return null;
    }
  }

  async readTicketTag(
    timeoutMs = 15000,
  ): Promise<{ tagUid: string; rawText: string; readerName: string }> {
    const tap = await this.getTargetTap(timeoutMs);
    const hceResult = await this.tryReadHcePayload(tap.reader);
    if (hceResult) {
      return {
        tagUid: hceResult.tagUid,
        rawText: hceResult.rawText,
        readerName: tap.readerName,
      };
    }

    if (!tap.uid) {
      throw new BadRequestException('UID kartu NFC tidak terbaca.');
    }

    const readBuffer = await this.readTagBytes(tap.reader, tap.card);
    const rawText = decodeLengthPrefixedNfcBuffer(readBuffer);
    if (!rawText) {
      throw new BadRequestException(
        'Kartu NFC kosong atau format payload tiket tidak valid.',
      );
    }

    return {
      tagUid: tap.uid,
      rawText,
      readerName: tap.readerName,
    };
  }

  async waitForTapUid(
    timeoutMs = 15000,
  ): Promise<{ tagUid: string; readerName: string }> {
    const tap = await this.getTargetTap(timeoutMs);
    if (!tap.uid) {
      throw new BadRequestException('UID kartu NFC tidak terbaca.');
    }

    return {
      tagUid: tap.uid,
      readerName: tap.readerName,
    };
  }

  private async getTargetTap(timeoutMs = 15000): Promise<NfcTapTarget> {
    await this.ensureReaders();

    if (this.readers.size === 0) {
      throw new BadRequestException(
        'Reader NFC ACS ACR122 tidak terdeteksi di server lokal.',
      );
    }

    const currentTap = this.activeCards.values().next().value as
      | NfcTapTarget
      | undefined;
    if (currentTap) {
      return Promise.resolve(currentTap);
    }

    return new Promise<NfcTapTarget>((resolve, reject) => {
      const waiter: TapWaiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const idx = this.tapWaiters.indexOf(waiter);
          if (idx !== -1) {
            this.tapWaiters.splice(idx, 1);
          }
          reject(
            new BadRequestException(
              'Waktu tunggu tap kartu NFC habis (15 detik). Silakan tempelkan kartu ke reader.',
            ),
          );
        }, timeoutMs),
      };

      this.tapWaiters.push(waiter);
    });
  }

  private isMifareClassicCard(
    reader: NfcReaderLike,
    card: NfcCardLike,
  ): boolean {
    if (typeof reader.authenticate !== 'function') return false;
    return normalizeTagUid(card?.uid ?? '').length === 8;
  }

  private async readTagBytes(
    reader: NfcReaderLike,
    card: NfcCardLike,
  ): Promise<Buffer> {
    if (this.isMifareClassicCard(reader, card)) {
      return this.readMifareClassicBytes(reader, card);
    }

    try {
      const headerBuf = await reader.read(4, 4, 4);
      if (headerBuf.length < 2) {
        throw new Error('Header panjang payload NFC terlalu pendek');
      }
      const payloadLen = headerBuf.readUInt16BE(0);
      if (payloadLen <= 0 || payloadLen > MAX_TYPE2_PAYLOAD_BYTES) {
        throw new Error(`Panjang payload NFC tidak valid: ${payloadLen}`);
      }
      const totalPaddedLen = Math.ceil((2 + payloadLen) / 4) * 4;
      return await reader.read(4, totalPaddedLen, 4);
    } catch (type2Err) {
      if (typeof reader.authenticate !== 'function') {
        throw new BadRequestException(
          `Gagal membaca kartu NFC: ${type2Err instanceof Error ? type2Err.message : String(type2Err)}`,
        );
      }
      return this.readMifareClassicBytes(reader, card);
    }
  }

  private async writeTagBytes(
    reader: NfcReaderLike,
    card: NfcCardLike,
    data: Buffer,
  ): Promise<void> {
    if (this.isMifareClassicCard(reader, card)) {
      await this.writeMifareClassicBytes(reader, card, data);
      return;
    }

    try {
      await reader.write(4, data, 4);
    } catch (type2Err) {
      if (typeof reader.authenticate !== 'function') {
        throw new BadRequestException(
          `Gagal menulis ke kartu NFC: ${type2Err instanceof Error ? type2Err.message : String(type2Err)}`,
        );
      }
      await this.writeMifareClassicBytes(reader, card, data);
    }
  }

  private async authenticateMifareBlock(
    reader: NfcReaderLike,
    block: number,
  ): Promise<void> {
    try {
      await reader.authenticate!(block, MIFARE_KEY_TYPE_A, MIFARE_DEFAULT_KEY);
    } catch {
      await reader.authenticate!(block, MIFARE_KEY_TYPE_B, MIFARE_DEFAULT_KEY);
    }
  }

  private async readMifareClassicBytes(
    reader: NfcReaderLike,
    _card: NfcCardLike,
  ): Promise<Buffer> {
    if (typeof reader.authenticate !== 'function') {
      throw new BadRequestException(
        'Reader tidak mendukung autentikasi MIFARE Classic.',
      );
    }

    await this.authenticateMifareBlock(reader, 4);
    const firstBlock = await reader.read(4, MIFARE_BLOCK_SIZE, MIFARE_BLOCK_SIZE);
    if (firstBlock.length < 2) {
      throw new BadRequestException('Header MIFARE Classic tidak valid.');
    }

    const payloadLen = firstBlock.readUInt16BE(0);
    if (payloadLen <= 0 || payloadLen > MAX_MIFARE_PAYLOAD_BYTES) {
      throw new BadRequestException(
        'Kartu MIFARE Classic kosong atau payload melebihi kapasitas.',
      );
    }

    const totalBytesNeeded = 2 + payloadLen;
    const blocksNeeded = Math.ceil(totalBytesNeeded / MIFARE_BLOCK_SIZE);
    const chunks: Buffer[] = [firstBlock];

    let authenticatedSector2 = false;
    for (let i = 1; i < blocksNeeded; i += 1) {
      const block = MIFARE_DATA_BLOCKS[i];
      if (block === undefined) {
        break;
      }
      if (block >= 8 && !authenticatedSector2) {
        await this.authenticateMifareBlock(reader, 8);
        authenticatedSector2 = true;
      }
      const chunk = await reader.read(
        block,
        MIFARE_BLOCK_SIZE,
        MIFARE_BLOCK_SIZE,
      );
      chunks.push(chunk);
    }

    return Buffer.concat(chunks);
  }

  private async writeMifareClassicBytes(
    reader: NfcReaderLike,
    _card: NfcCardLike,
    data: Buffer,
  ): Promise<void> {
    if (typeof reader.authenticate !== 'function') {
      throw new BadRequestException(
        'Reader tidak mendukung autentikasi MIFARE Classic.',
      );
    }

    const maxBytes = MIFARE_DATA_BLOCKS.length * MIFARE_BLOCK_SIZE;
    if (data.length > maxBytes) {
      throw new BadRequestException(
        `Ukuran payload NFC (${data.length} byte) melebihi kapasitas MIFARE Classic (${maxBytes} byte).`,
      );
    }

    await this.authenticateMifareBlock(reader, 4);

    let authenticatedSector2 = false;
    const blocksCount = Math.ceil(data.length / MIFARE_BLOCK_SIZE);
    for (let i = 0; i < blocksCount; i += 1) {
      const block = MIFARE_DATA_BLOCKS[i];
      if (block === undefined) {
        break;
      }
      if (block >= 8 && !authenticatedSector2) {
        await this.authenticateMifareBlock(reader, 8);
        authenticatedSector2 = true;
      }

      const slice = data.subarray(
        i * MIFARE_BLOCK_SIZE,
        (i + 1) * MIFARE_BLOCK_SIZE,
      );
      const blockBuf = Buffer.alloc(MIFARE_BLOCK_SIZE, 0x00);
      slice.copy(blockBuf, 0);
      await reader.write(block, blockBuf, MIFARE_BLOCK_SIZE);
    }
  }
}
