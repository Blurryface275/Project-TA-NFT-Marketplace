import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { InternalApiGuard } from '../common/internal-api-guard';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

describe('TicketsController', () => {
  const originalInternalKey = process.env.INTERNAL_API_KEY;
  const originalNodeEnv = process.env.NODE_ENV;

  let app: INestApplication;
  let mockTicketsService: {
    getOrderEntity: jest.Mock;
    processPaidOrder: jest.Mock;
    getUserTickets: jest.Mock;
    getNfcStatus: jest.Mock;
    readTicketFromNfc: jest.Mock;
    writeTicketToNfc: jest.Mock;
    prepareNfcWrite: jest.Mock;
    confirmNfcWrite: jest.Mock;
    verifyNfcTagPayload: jest.Mock;
    provisionNfcHce: jest.Mock;
  };

  beforeEach(async () => {
    process.env.INTERNAL_API_KEY = 'test-internal-api-key';
    process.env.NODE_ENV = 'test';

    mockTicketsService = {
      getOrderEntity: jest.fn(),
      processPaidOrder: jest.fn(),
      getUserTickets: jest.fn(),
      getNfcStatus: jest.fn(),
      readTicketFromNfc: jest.fn(),
      writeTicketToNfc: jest.fn(),
      prepareNfcWrite: jest.fn(),
      confirmNfcWrite: jest.fn(),
      verifyNfcTagPayload: jest.fn(),
      provisionNfcHce: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [TicketsController],
      providers: [
        Reflector,
        InternalApiGuard,
        { provide: TicketsService, useValue: mockTicketsService },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    if (originalInternalKey === undefined) {
      delete process.env.INTERNAL_API_KEY;
    } else {
      process.env.INTERNAL_API_KEY = originalInternalKey;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (app) {
      await app.close();
    }
    jest.restoreAllMocks();
  });

  describe('POST /api/tickets/simulate-pay/:orderId', () => {
    it('returns 403 Forbidden when NODE_ENV is production even with valid x-internal-key', async () => {
      process.env.NODE_ENV = 'production';

      await request(app.getHttpServer())
        .post('/api/tickets/simulate-pay/ORDER-123')
        .set('x-internal-key', 'test-internal-api-key')
        .expect(403);

      expect(mockTicketsService.getOrderEntity).not.toHaveBeenCalled();
      expect(mockTicketsService.processPaidOrder).not.toHaveBeenCalled();
    });

    it('succeeds when NODE_ENV is not production and x-internal-key is valid', async () => {
      process.env.NODE_ENV = 'development';
      const fakeOrder = { id: 'ORDER-123' };
      mockTicketsService.getOrderEntity.mockResolvedValue(fakeOrder);
      mockTicketsService.processPaidOrder.mockResolvedValue({
        status: 'success',
        orderId: 'ORDER-123',
      });

      const res = await request(app.getHttpServer())
        .post('/api/tickets/simulate-pay/ORDER-123')
        .set('x-internal-key', 'test-internal-api-key')
        .expect(201);

      expect(res.body).toEqual({ status: 'success', orderId: 'ORDER-123' });
      expect(mockTicketsService.getOrderEntity).toHaveBeenCalledWith('ORDER-123');
      expect(mockTicketsService.processPaidOrder).toHaveBeenCalledWith(
        fakeOrder,
        expect.stringMatching(/^SIMULATED-\d+$/),
      );
    });

    it('returns 401 Unauthorized when x-internal-key is missing', async () => {
      process.env.NODE_ENV = 'development';

      await request(app.getHttpServer())
        .post('/api/tickets/simulate-pay/ORDER-123')
        .expect(401);

      expect(mockTicketsService.getOrderEntity).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/tickets/my-tickets/:walletAddress', () => {
    it('returns 200 with persisted categoryId values when x-internal-key is valid', async () => {
      const wallet = '0x1234567890abcdef1234567890abcdef12345678';
      const expected = [
        {
          tokenId: 10,
          eventId: 2,
          categoryId: 4,
          originalPrice: 500000,
          used: false,
          owner: wallet,
          seatIndex: 1,
          isListed: false,
        },
      ];
      mockTicketsService.getUserTickets.mockResolvedValue(expected);

      const res = await request(app.getHttpServer())
        .get(`/api/tickets/my-tickets/${wallet}`)
        .set('x-internal-key', 'test-internal-api-key')
        .expect(200);

      expect(res.body).toEqual(expected);
      expect(mockTicketsService.getUserTickets).toHaveBeenCalledWith(wallet);
    });

    it('returns 401 Unauthorized without x-internal-key', async () => {
      await request(app.getHttpServer())
        .get('/api/tickets/my-tickets/0x1234567890abcdef1234567890abcdef12345678')
        .expect(401);

      expect(mockTicketsService.getUserTickets).not.toHaveBeenCalled();
    });
  });

  describe('NFC routes', () => {
    it('GET /api/tickets/nfc/status delegates to getNfcStatus', async () => {
      const status = { available: true, readers: ['ACS ACR122 0'], activeCardUid: '04AABBCC' };
      mockTicketsService.getNfcStatus.mockReturnValue(status);

      const res = await request(app.getHttpServer())
        .get('/api/tickets/nfc/status')
        .set('x-internal-key', 'test-internal-api-key')
        .expect(200);

      expect(res.body).toEqual(status);
      expect(mockTicketsService.getNfcStatus).toHaveBeenCalledTimes(1);
    });

    it('POST /api/tickets/nfc/read delegates to readTicketFromNfc', async () => {
      const payload = { tokenId: 7, tagUid: '04AABBCC', nfcProof: 'abcd1234abcd1234' };
      mockTicketsService.readTicketFromNfc.mockResolvedValue(payload);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/nfc/read')
        .set('x-internal-key', 'test-internal-api-key')
        .expect(201);

      expect(res.body).toEqual(payload);
      expect(mockTicketsService.readTicketFromNfc).toHaveBeenCalledTimes(1);
    });

    it('POST /api/tickets/:tokenId/nfc-write delegates to writeTicketToNfc', async () => {
      const result = { success: true, tokenId: 7, tagUid: '04AABBCC' };
      mockTicketsService.writeTicketToNfc.mockResolvedValue(result);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/7/nfc-write')
        .set('x-internal-key', 'test-internal-api-key')
        .send({ walletAddress: '0x1234567890abcdef1234567890abcdef12345678' })
        .expect(201);

      expect(res.body).toEqual(result);
      expect(mockTicketsService.writeTicketToNfc).toHaveBeenCalledWith(7, {
        walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
      });
    });

    it('POST /api/tickets/:tokenId/nfc-prepare-write delegates to prepareNfcWrite', async () => {
      const result = {
        rawText: 'NFTIX1|7|0x1234567890abcdef1234567890abcdef12345678|abcd1234abcd1234',
        tagUid: '04AABBCC',
        ownerWallet: '0x1234567890abcdef1234567890abcdef12345678',
      };
      mockTicketsService.prepareNfcWrite.mockResolvedValue(result);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/7/nfc-prepare-write')
        .set('x-internal-key', 'test-internal-api-key')
        .send({
          tagUid: '04AABBCC',
          walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
        })
        .expect(201);

      expect(res.body).toEqual(result);
      expect(mockTicketsService.prepareNfcWrite).toHaveBeenCalledWith(7, {
        tagUid: '04AABBCC',
        walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
      });
    });

    it('POST /api/tickets/:tokenId/nfc-confirm-write delegates to confirmNfcWrite', async () => {
      const result = {
        success: true,
        tokenId: 7,
        tagUid: '04AABBCC',
        ownerWallet: '0x1234567890abcdef1234567890abcdef12345678',
      };
      mockTicketsService.confirmNfcWrite.mockResolvedValue(result);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/7/nfc-confirm-write')
        .set('x-internal-key', 'test-internal-api-key')
        .send({
          tagUid: '04AABBCC',
          walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
        })
        .expect(201);

      expect(res.body).toEqual(result);
      expect(mockTicketsService.confirmNfcWrite).toHaveBeenCalledWith(7, {
        tagUid: '04AABBCC',
        walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
      });
    });

    it('POST /api/tickets/nfc/verify-tag delegates to verifyNfcTagPayload', async () => {
      const payload = {
        tokenId: 7,
        walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
        tagUid: '04AABBCC',
        nfcProof: 'abcd1234abcd1234',
        eventName: 'Konser NFTix',
        categoryName: 'VIP',
      };
      mockTicketsService.verifyNfcTagPayload.mockResolvedValue(payload);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/nfc/verify-tag')
        .set('x-internal-key', 'test-internal-api-key')
        .send({
          tagUid: '04AABBCC',
          rawText: 'NFTIX1|7|0x1234567890abcdef1234567890abcdef12345678|abcd1234abcd1234',
        })
        .expect(201);

      expect(res.body).toEqual(payload);
      expect(mockTicketsService.verifyNfcTagPayload).toHaveBeenCalledWith({
        tagUid: '04AABBCC',
        rawText: 'NFTIX1|7|0x1234567890abcdef1234567890abcdef12345678|abcd1234abcd1234',
      });
    });

    it('POST /api/tickets/:tokenId/nfc-hce-provision delegates to provisionNfcHce', async () => {
      const result = {
        tokenId: 7,
        hceTagId: 'HCE0123456789ABCDEF',
        rawText: 'NFTIXH1|7|0x1234567890abcdef1234567890abcdef12345678|HCE0123456789ABCDEF|abcd1234abcd1234',
        deepLinkUrl: 'nftix://nfc/import?payload=NFTIXH1%7C7',
      };
      mockTicketsService.provisionNfcHce.mockResolvedValue(result);

      const res = await request(app.getHttpServer())
        .post('/api/tickets/7/nfc-hce-provision')
        .set('x-internal-key', 'test-internal-api-key')
        .send({ walletAddress: '0x1234567890abcdef1234567890abcdef12345678' })
        .expect(201);

      expect(res.body).toEqual(result);
      expect(mockTicketsService.provisionNfcHce).toHaveBeenCalledWith(7, {
        walletAddress: '0x1234567890abcdef1234567890abcdef12345678',
      });
    });
  });
});
