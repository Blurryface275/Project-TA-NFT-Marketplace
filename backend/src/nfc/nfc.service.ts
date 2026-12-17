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

    throw new BadRequestException(
      'Yang ditempel bukan HP dengan tiket NFTix aktif. Buka aplikasi NFTix NFC di HP, lalu tempel lagi.',
    );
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
              'Waktu tunggu tap NFC habis (15 detik). Tempelkan HP ke reader.',
            ),
          );
        }, timeoutMs),
      };

      this.tapWaiters.push(waiter);
    });
  }
}
