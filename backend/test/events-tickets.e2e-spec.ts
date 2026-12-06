import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  encodeErrorResult,
} from 'viem';
import { PasskeyCredential } from '../src/auth/entities/passkey-credential.entity';
import { MailService } from '../src/auth/mail.service';
import { InternalApiGuard } from '../src/common/internal-api-guard';
import { Customer } from '../src/customers/entities/customer.entity';
import { Event, EventChainStatus } from '../src/events/entities/event.entity';
import { TicketCategory } from '../src/events/entities/ticket-category.entity';
import { EventsController } from '../src/events/events.controller';
import { EventsService } from '../src/events/events.service';
import { Order } from '../src/tickets/entities/order.entity';
import { ResaleListing } from '../src/tickets/entities/resale-listing.entity';
import { TicketCache } from '../src/tickets/entities/ticket-cache.entity';
import { TICKET_CONTRACT_ABI } from '../src/tickets/ticket-abi';
import { TicketsController } from '../src/tickets/tickets.controller';
import { TicketsService } from '../src/tickets/tickets.service';

describe('Events & Tickets Functional HTTP (e2e)', () => {
  let app: INestApplication;
  let eventsService: EventsService;
  let ticketsService: TicketsService;
  let previousInternalKey: string | undefined;

  const INTERNAL_KEY = 'e2e-internal-secret-key';

  let eventRepository: {
    create: jest.Mock;
    createQueryBuilder: jest.Mock;
    update: jest.Mock;
    findOne: jest.Mock;
    find: jest.Mock;
  };
  let ticketCategoryRepository: {
    create: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let ticketCacheRepository: {
    count: jest.Mock;
    findOne: jest.Mock;
  };
  let dataSource: {
    query: jest.Mock;
    transaction: jest.Mock;
  };
  let eventsWriteContract: jest.Mock;
  let eventsWaitReceipt: jest.Mock;
  let eventsReadContract: jest.Mock;
  let ticketsReadContract: jest.Mock;

  beforeAll(async () => {
    previousInternalKey = process.env.INTERNAL_API_KEY;
    process.env.INTERNAL_API_KEY = INTERNAL_KEY;

    eventRepository = {
      create: jest.fn((data: Partial<Event>) => ({ ...data })),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ max: '10' }),
      })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findOne: jest.fn(),
      find: jest.fn(),
    };

    ticketCategoryRepository = {
      create: jest.fn((data: Partial<TicketCategory>) => ({ ...data })),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ max: '20' }),
      })),
    };

    ticketCacheRepository = {
      count: jest.fn().mockResolvedValue(0),
      findOne: jest.fn(),
    };

    dataSource = {
      query: jest.fn().mockResolvedValue([
        {
          id: 1,
          status: 'ACTIVE',
          organization_name: 'Soundfest Organizer',
        },
      ]),
      transaction: jest.fn(async (cb: (manager: { save: jest.Mock }) => Promise<unknown>) =>
        cb({
          save: jest.fn(async (entity: Record<string, unknown>) => {
            if ('eventName' in entity) {
              return { id: 88, ...entity };
            }
            return entity;
          }),
        }),
      ),
    };

    const configMap: Record<string, string> = {
      SEPOLIA_RPC_URL: 'https://rpc.sepolia.org',
      ADMIN_PRIVATE_KEY: `0x${'1'.repeat(64)}`,
      TICKET_CONTRACT_ADDRESS: `0x${'2'.repeat(40)}`,
      MARKETPLACE_CONTRACT_ADDRESS: `0x${'3'.repeat(40)}`,
      MIDTRANS_SERVER_KEY: 'SB-Mid-server-test-key',
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [EventsController, TicketsController],
      providers: [
        EventsService,
        TicketsService,
        InternalApiGuard,
        Reflector,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => configMap[key]),
          },
        },
        { provide: getRepositoryToken(Event), useValue: eventRepository },
        { provide: getRepositoryToken(TicketCategory), useValue: ticketCategoryRepository },
        { provide: getRepositoryToken(TicketCache), useValue: ticketCacheRepository },
        { provide: getRepositoryToken(Order), useValue: {} },
        { provide: getRepositoryToken(ResaleListing), useValue: {} },
        { provide: getRepositoryToken(Customer), useValue: {} },
        { provide: getRepositoryToken(PasskeyCredential), useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();

    eventsService = moduleFixture.get<EventsService>(EventsService);
    ticketsService = moduleFixture.get<TicketsService>(TicketsService);

    eventsWriteContract = jest.fn();
    eventsWaitReceipt = jest.fn();
    eventsReadContract = jest.fn();
    ticketsReadContract = jest.fn();

    const eventsInternal = eventsService as unknown as {
      walletClient: { writeContract: jest.Mock };
      publicClient: { waitForTransactionReceipt: jest.Mock; readContract: jest.Mock };
    };
    eventsInternal.walletClient = { writeContract: eventsWriteContract };
    eventsInternal.publicClient = {
      waitForTransactionReceipt: eventsWaitReceipt,
      readContract: eventsReadContract,
    };

    const ticketsInternal = ticketsService as unknown as {
      publicClient: { readContract: jest.Mock };
    };
    ticketsInternal.publicClient = { readContract: ticketsReadContract };

    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterAll(async () => {
    if (previousInternalKey === undefined) {
      delete process.env.INTERNAL_API_KEY;
    } else {
      process.env.INTERNAL_API_KEY = previousInternalKey;
    }
    jest.restoreAllMocks();
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    dataSource.query.mockResolvedValue([
      {
        id: 1,
        status: 'ACTIVE',
        organization_name: 'Soundfest Organizer',
      },
    ]);
  });

  it('rejects requests without x-internal-key with 401', async () => {
    await request(app.getHttpServer()).get('/api/events/1').expect(401);
    await request(app.getHttpServer()).get('/api/tickets/123456789').expect(401);
  });

  it('POST /api/events executes createEvent -> setSaleStartTime (once) -> addCategory -> batched preMint and returns 201 ACTIVE', async () => {
    const startDate = new Date(Date.now() + 86_400_000 * 14).toISOString();
    const saleStartTime = new Date(Date.now() + 86_400_000 * 3).toISOString();
    const calls: string[] = [];

    eventsWriteContract.mockImplementation(
      async (params: { functionName: string }) => {
        calls.push(params.functionName);
        return `0x${params.functionName}-${calls.length}` as `0x${string}`;
      },
    );
    eventsWaitReceipt.mockResolvedValue({
      status: 'success',
      blockNumber: 12345n,
    });

    const res = await request(app.getHttpServer())
      .post('/api/events')
      .set('x-internal-key', INTERNAL_KEY)
      .send({
        eventName: 'Soundfest Jakarta 2027',
        startDate,
        saleStartTime,
        venueLocation: 'Gelora Bung Karno',
        category: 'konser musik',
        capacity: 120,
        organizersId: 1,
        ticketCategories: JSON.stringify([{ name: 'VIP', price: 500000, quota: 120 }]),
      })
      .expect(201);

    expect(calls).toEqual([
      'createEvent',
      'setSaleStartTime',
      'addCategory',
      'preMint',
      'preMint',
      'preMint',
    ]);
    expect(res.body.success).toBe(true);
    expect(res.body.event.chainStatus).toBe(EventChainStatus.ACTIVE);
    expect(res.body.blockchain.categoriesTx[0].preMintTxHashes).toHaveLength(3);
  });

  it('POST /api/events/:id/retry-chain resumes partial preMint from getCategory().preMinted and returns 201', async () => {
    const revert = (errorName: string, args: bigint[]) =>
      new ContractFunctionExecutionError(
        new ContractFunctionRevertedError({
          abi: TICKET_CONTRACT_ABI,
          functionName: 'addCategory',
          data: encodeErrorResult({
            abi: TICKET_CONTRACT_ABI,
            errorName: errorName as 'EventAlreadyExists',
            args: args as [bigint],
          }),
        }),
        { abi: TICKET_CONTRACT_ABI, functionName: 'addCategory', args: [] },
      );

    eventRepository.findOne.mockResolvedValue({
      id: 88,
      onChainEventId: '11',
      eventName: 'Soundfest Jakarta 2027',
      startDate: new Date(Date.now() + 86_400_000 * 14),
      saleStartTime: null,
      venueLocation: 'Gelora Bung Karno',
      capacity: 120,
      organizersId: 1,
      maxPerWallet: 1,
      chainStatus: EventChainStatus.FAILED,
      metadataUri: 'https://gateway.pinata.cloud/ipfs/QmMeta',
      ticketCategories: [
        { id: '21', name: 'VIP', price: 500000, quota: 120 },
      ],
    });

    eventsReadContract.mockResolvedValue({
      exists: true,
      preMinted: 50,
      sold: 0,
      quota: 120,
    });

    const preMintCounts: number[] = [];
    eventsWriteContract.mockImplementation(
      async (params: { functionName: string; args: unknown[] }) => {
        if (params.functionName === 'createEvent') {
          throw revert('EventAlreadyExists', [11n]);
        }
        if (params.functionName === 'addCategory') {
          throw revert('CategoryAlreadyExist', [11n, 21n]);
        }
        if (params.functionName === 'preMint') {
          preMintCounts.push(Number(params.args[2]));
        }
        return `0x${params.functionName}-${preMintCounts.length}` as `0x${string}`;
      },
    );
    eventsWaitReceipt.mockResolvedValue({
      status: 'success',
      blockNumber: 12346n,
    });

    const res = await request(app.getHttpServer())
      .post('/api/events/88/retry-chain')
      .set('x-internal-key', INTERNAL_KEY)
      .expect(201);

    expect(eventsReadContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'getCategory',
        args: [11n, 21n],
      }),
    );
    expect(preMintCounts).toEqual([50, 20]);
    expect(res.body.success).toBe(true);
    expect(res.body.event.chainStatus).toBe(EventChainStatus.ACTIVE);
    expect(res.body.blockchain.categoriesTx[0].preMintTxHashes).toHaveLength(2);
  });

  it('GET /api/events/:id and GET /api/events/organizer/:id return enriched ticket stats', async () => {
    const eventRow = {
      id: 88,
      onChainEventId: '11',
      eventName: 'Soundfest Jakarta 2027',
      capacity: 120,
      organizersId: 1,
      ticketCategories: [
        { id: '21', name: 'VIP', price: 500000, quota: 120 },
      ],
    };

    eventRepository.findOne.mockResolvedValue(eventRow);
    eventRepository.find.mockResolvedValue([eventRow]);
    ticketCacheRepository.count
      .mockResolvedValueOnce(40)
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(40)
      .mockResolvedValueOnce(10);

    const singleRes = await request(app.getHttpServer())
      .get('/api/events/88')
      .set('x-internal-key', INTERNAL_KEY)
      .expect(200);

    expect(singleRes.body).toMatchObject({
      id: 88,
      totalQuota: 120,
      soldTickets: 40,
      usedTickets: 10,
      checkInRate: 25,
    });

    const listRes = await request(app.getHttpServer())
      .get('/api/events/organizer/1')
      .set('x-internal-key', INTERNAL_KEY)
      .expect(200);

    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0]).toMatchObject({
      id: 88,
      totalQuota: 120,
      soldTickets: 40,
      usedTickets: 10,
      checkInRate: 25,
    });
  });

  it('GET /api/tickets/:tokenId returns 200 with full 12-field TicketInfo', async () => {
    const ownerAddr = '0x1111111111111111111111111111111111111111';
    const identityHash = `0x${'ab'.repeat(32)}`;
    ticketsReadContract.mockResolvedValue({
      tokenId: 123456789n,
      eventId: 11n,
      categoryId: 21n,
      eventName: 'Soundfest Jakarta 2027',
      categoryName: 'VIP',
      organizerName: 'Soundfest Organizer',
      eventURI: 'https://gateway.pinata.cloud/ipfs/QmMeta',
      originalPrice: 500000n,
      used: false,
      owner: ownerAddr,
      ownerIdentityHash: identityHash,
      purchasedAt: 1800000000n,
    });

    const res = await request(app.getHttpServer())
      .get('/api/tickets/123456789')
      .set('x-internal-key', INTERNAL_KEY)
      .expect(200);

    expect(res.body).toEqual({
      tokenId: 123456789,
      eventId: 11,
      categoryId: 21,
      eventName: 'Soundfest Jakarta 2027',
      categoryName: 'VIP',
      organizerName: 'Soundfest Organizer',
      eventURI: 'https://gateway.pinata.cloud/ipfs/QmMeta',
      originalPrice: 500000,
      used: false,
      owner: ownerAddr,
      ownerIdentityHash: identityHash,
      purchasedAt: 1800000000,
    });
  });
});
