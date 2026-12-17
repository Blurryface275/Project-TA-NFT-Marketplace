import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  encodeErrorResult,
} from 'viem';
import { TICKET_CONTRACT_ABI } from '../tickets/ticket-abi';
import { TicketCache } from '../tickets/entities/ticket-cache.entity';
import { CreateEventDto } from './dto/create-event.dto';
import { Event, EventChainStatus } from './entities/event.entity';
import { TicketCategory } from './entities/ticket-category.entity';
import {
  buildCreateEventInput,
  buildEventMetadataPayload,
  formatPinataGatewayUri,
  normalizeOrganizerName,
  planPreMintBatches,
} from './event-chain.domain';
import { EventsService } from './events.service';

describe('EventsService - MySQL-first create synchronization', () => {
  let service: EventsService;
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
  };
  let managerSave: jest.Mock;
  let dataSource: {
    query: jest.Mock;
    transaction: jest.Mock;
  };
  let writeContractMock: jest.Mock;
  let waitForTransactionReceiptMock: jest.Mock;
  let readContractMock: jest.Mock;
  let configMap: Record<string, string>;
  let configServiceMock: { get: jest.Mock };

  const buildDto = (overrides: Partial<CreateEventDto> = {}): CreateEventDto => ({
    eventName: 'Soundfest Jakarta 2027',
    startDate: new Date(Date.now() + 86_400_000 * 14).toISOString(),
    venueLocation: 'Gelora Bung Karno',
    category: 'konser musik',
    capacity: 100,
    organizersId: 1,
    ticketCategories: JSON.stringify([
      { name: 'VIP', price: 500000, quota: 40 },
      { name: 'Festival', price: 200000, quota: 60 },
    ]),
    ...overrides,
  });

  beforeEach(async () => {
    eventRepository = {
      create: jest.fn((data: Partial<Event>) => ({ ...data })),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ max: '4' }),
      })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findOne: jest.fn(),
      find: jest.fn(),
    };

    ticketCategoryRepository = {
      create: jest.fn((data: Partial<TicketCategory>) => ({ ...data })),
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ max: '9' }),
      })),
    };

    ticketCacheRepository = {
      count: jest.fn().mockResolvedValue(0),
    };

    managerSave = jest.fn(async (entity: Record<string, unknown>) => {
      if ('eventName' in entity) {
        return { id: 55, ...entity };
      }
      return entity;
    });

    dataSource = {
      query: jest.fn().mockResolvedValue([
        {
          id: 1,
          status: 'ACTIVE',
          organization_name: 'Soundfest Organizer',
        },
      ]),
      transaction: jest.fn(
        async (cb: (manager: { save: jest.Mock }) => Promise<unknown>) =>
          cb({ save: managerSave }),
      ),
    };

    configMap = {
      SEPOLIA_RPC_URL: 'https://rpc.sepolia.org',
      ADMIN_PRIVATE_KEY: `0x${'1'.repeat(64)}`,
      TICKET_CONTRACT_ADDRESS: `0x${'2'.repeat(40)}`,
    };
    configServiceMock = {
      get: jest.fn((key: string) => configMap[key]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EventsService,
        {
          provide: getRepositoryToken(Event),
          useValue: eventRepository,
        },
        {
          provide: getRepositoryToken(TicketCategory),
          useValue: ticketCategoryRepository,
        },
        {
          provide: getRepositoryToken(TicketCache),
          useValue: ticketCacheRepository,
        },
        {
          provide: ConfigService,
          useValue: configServiceMock,
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    service = module.get<EventsService>(EventsService);

    writeContractMock = jest.fn();
    waitForTransactionReceiptMock = jest.fn();
    readContractMock = jest.fn();

    const internal = service as unknown as {
      walletClient: { writeContract: jest.Mock };
      publicClient: {
        waitForTransactionReceipt: jest.Mock;
        readContract: jest.Mock;
      };
    };
    internal.walletClient = { writeContract: writeContractMock };
    internal.publicClient = {
      waitForTransactionReceipt: waitForTransactionReceiptMock,
      readContract: readContractMock,
    };

    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('saves Event as PENDING in MySQL BEFORE Sepolia createEvent, addCategory & batched preMint, then marks it ACTIVE, and defaults maxPerWallet to 1', async () => {
    const callOrder: string[] = [];

    writeContractMock.mockImplementation(
      async (params: { functionName: string; args: unknown[] }) => {
        callOrder.push(`write:${params.functionName}`);
        return `0x${params.functionName}` as `0x${string}`;
      },
    );
    waitForTransactionReceiptMock.mockImplementation(
      async (params: { hash: string }) => {
        callOrder.push(`receipt:${params.hash}`);
        return { status: 'success', blockNumber: 12345n };
      },
    );
    dataSource.transaction.mockImplementation(
      async (cb: (manager: { save: jest.Mock }) => Promise<unknown>) => {
        callOrder.push('db:transaction');
        return cb({ save: managerSave });
      },
    );
    eventRepository.update.mockImplementation(
      async (
        _id: number,
        patch: { chainStatus?: EventChainStatus; saleStartTime?: Date },
      ) => {
        callOrder.push(
          patch.saleStartTime
            ? 'db:saleStartTime'
            : `db:status:${patch.chainStatus}`,
        );
        return { affected: 1 };
      },
    );

    const res = await service.create(buildDto());

    expect(res.success).toBe(true);
    expect(res.event.maxPerWallet).toBe(1);
    expect(res.event.chainStatus).toBe(EventChainStatus.ACTIVE);
    expect(res.categories).toHaveLength(2);
    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        chainStatus: EventChainStatus.PENDING,
        onChainEventId: '5',
        saleStartTime: null,
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        functionName: 'createEvent',
        args: [
          {
            eventId: 5n,
            organizer: expect.any(String),
            organizerId: 1n,
            organizerName: 'Soundfest Organizer',
            eventName: 'Soundfest Jakarta 2027',
            venueLocation: 'Gelora Bung Karno',
            eventTimestamp: expect.any(BigInt),
            maxPerWallet: 1,
            eventURI: expect.any(String),
          },
        ],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        functionName: 'setSaleStartTime',
        args: [5n, expect.any(BigInt)],
      }),
    );
    const setSaleCall = writeContractMock.mock.calls[1][0] as {
      args: [bigint, bigint];
    };
    // event reguler: nilai di MySQL harus sama dengan yang dikirim ke chain
    const savedSaleStart = (
      eventRepository.update.mock.calls[0] as [number, { saleStartTime: Date }]
    )[1].saleStartTime;
    expect(savedSaleStart.getTime()).toBe(Number(setSaleCall.args[1]) * 1000);
    expect(res.event.saleStartTime).toEqual(savedSaleStart);
    expect(writeContractMock).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        functionName: 'addCategory',
        args: [5n, 10n, 'VIP', 500000n, 40],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        functionName: 'preMint',
        args: [5n, 10n, 40],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({
        functionName: 'addCategory',
        args: [5n, 11n, 'Festival', 200000n, 60],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      6,
      expect.objectContaining({
        functionName: 'preMint',
        args: [5n, 11n, 50],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      7,
      expect.objectContaining({
        functionName: 'preMint',
        args: [5n, 11n, 10],
      }),
    );
    expect(res.blockchain.categoriesTx).toEqual([
      {
        categoryId: '10',
        name: 'VIP',
        txHash: '0xaddCategory',
        blockNumber: '12345',
        preMintTxHashes: ['0xpreMint'],
      },
      {
        categoryId: '11',
        name: 'Festival',
        txHash: '0xaddCategory',
        blockNumber: '12345',
        preMintTxHashes: ['0xpreMint', '0xpreMint'],
      },
    ]);
    expect(callOrder).toEqual([
      'db:transaction',
      'write:createEvent',
      'receipt:0xcreateEvent',
      'db:saleStartTime',
      'write:setSaleStartTime',
      'receipt:0xsetSaleStartTime',
      'write:addCategory',
      'receipt:0xaddCategory',
      'write:preMint',
      'receipt:0xpreMint',
      'write:addCategory',
      'receipt:0xaddCategory',
      'write:preMint',
      'receipt:0xpreMint',
      'write:preMint',
      'receipt:0xpreMint',
      'db:status:ACTIVE',
    ]);
    expect(managerSave).toHaveBeenCalledTimes(3);
  });

  it('marks Event FAILED (row kept, ID stays reserved) when Sepolia createEvent writeContract rejects', async () => {
    writeContractMock.mockRejectedValueOnce(new Error('Sepolia RPC timeout'));

    await expect(service.create(buildDto())).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(managerSave).toHaveBeenCalledTimes(3);
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.FAILED,
    });
    expect(eventRepository.update).not.toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.ACTIVE,
    });
  });

  it('marks Event FAILED and skips addCategory when Sepolia createEvent receipt is reverted', async () => {
    writeContractMock.mockResolvedValueOnce('0xcreateHash');
    waitForTransactionReceiptMock.mockResolvedValueOnce({
      status: 'reverted',
      blockNumber: 100n,
    });

    await expect(service.create(buildDto())).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(writeContractMock).toHaveBeenCalledTimes(1);
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.FAILED,
    });
  });

  it('marks Event FAILED when addCategory reverts after createEvent succeeds', async () => {
    writeContractMock
      .mockResolvedValueOnce('0xcreateHash')
      .mockResolvedValueOnce('0xsaleHash')
      .mockResolvedValueOnce('0xcat1Hash');
    waitForTransactionReceiptMock
      .mockResolvedValueOnce({ status: 'success', blockNumber: 100n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 101n })
      .mockResolvedValueOnce({ status: 'reverted', blockNumber: 102n });

    await expect(service.create(buildDto())).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.FAILED,
    });
  });

  it('retryChainSync skips steps already on-chain (EventAlreadyExists / CategoryAlreadyExist) and sends only missing addCategory + preMint', async () => {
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
      id: 55,
      organizersId: 1,
      eventName: 'Soundfest Jakarta 2027',
      venueLocation: 'Gelora Bung Karno',
      onChainEventId: '5',
      startDate: new Date(Date.now() + 86_400_000),
      maxPerWallet: 1,
      metadataUri: 'https://gateway/ipfs/meta',
      chainStatus: EventChainStatus.FAILED,
      ticketCategories: [
        { id: '10', name: 'VIP', price: 500000, quota: 40 },
        { id: '11', name: 'Festival', price: 200000, quota: 60 },
      ],
    });
    readContractMock.mockResolvedValueOnce({
      exists: true,
      price: 500000n,
      quota: 40,
      preMinted: 40,
      sold: 0,
      name: 'VIP',
    });
    writeContractMock
      .mockRejectedValueOnce(revert('EventAlreadyExists', [5n]))
      .mockResolvedValueOnce('0xsaleStartTime')
      .mockRejectedValueOnce(revert('CategoryAlreadyExist', [5n, 10n]))
      .mockResolvedValueOnce('0xcat11')
      .mockResolvedValueOnce('0xpremint11_1')
      .mockResolvedValueOnce('0xpremint11_2');
    waitForTransactionReceiptMock
      .mockResolvedValueOnce({ status: 'success', blockNumber: 199n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 200n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 201n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 202n });

    const res = await service.retryChainSync(55);

    expect(res.success).toBe(true);
    expect(readContractMock).toHaveBeenCalledTimes(1);
    expect(readContractMock).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'getCategory',
        args: [5n, 10n],
      }),
    );
    expect(writeContractMock).toHaveBeenCalledTimes(6);
    expect(waitForTransactionReceiptMock).toHaveBeenCalledTimes(4);
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.ACTIVE,
    });
  });

  it('retryChainSync resumes preMint from alreadyPreMinted when a category was partially pre-minted', async () => {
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
      id: 55,
      organizersId: 1,
      eventName: 'Soundfest Jakarta 2027',
      venueLocation: 'Gelora Bung Karno',
      onChainEventId: '5',
      startDate: new Date(Date.now() + 86_400_000),
      maxPerWallet: 1,
      metadataUri: 'https://gateway/ipfs/meta',
      chainStatus: EventChainStatus.FAILED,
      ticketCategories: [
        { id: '11', name: 'Festival', price: 200000, quota: 120 },
      ],
    });
    readContractMock.mockResolvedValueOnce({
      exists: true,
      price: 200000n,
      quota: 120,
      preMinted: 50,
      sold: 0,
      name: 'Festival',
    });
    writeContractMock
      .mockRejectedValueOnce(revert('EventAlreadyExists', [5n]))
      .mockResolvedValueOnce('0xsaleStartTime')
      .mockRejectedValueOnce(revert('CategoryAlreadyExist', [5n, 11n]))
      .mockResolvedValueOnce('0xpremint_batch2')
      .mockResolvedValueOnce('0xpremint_batch3');
    waitForTransactionReceiptMock
      .mockResolvedValueOnce({ status: 'success', blockNumber: 300n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 301n })
      .mockResolvedValueOnce({ status: 'success', blockNumber: 302n });

    const res = await service.retryChainSync(55);

    expect(res.success).toBe(true);
    expect(readContractMock).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'getCategory',
        args: [5n, 11n],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        functionName: 'preMint',
        args: [5n, 11n, 50],
      }),
    );
    expect(writeContractMock).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({
        functionName: 'preMint',
        args: [5n, 11n, 20],
      }),
    );
    expect(res.blockchain?.categoriesTx).toEqual([
      {
        categoryId: '11',
        name: 'Festival',
        txHash: null,
        blockNumber: null,
        preMintTxHashes: ['0xpremint_batch2', '0xpremint_batch3'],
      },
    ]);
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.ACTIVE,
    });
  });

  it('retryChainSync marks Event FAILED again when an unrelated revert happens', async () => {
    eventRepository.findOne.mockResolvedValue({
      id: 55,
      organizersId: 1,
      eventName: 'Soundfest Jakarta 2027',
      venueLocation: 'Gelora Bung Karno',
      onChainEventId: '5',
      startDate: new Date(Date.now() + 86_400_000),
      maxPerWallet: 1,
      metadataUri: 'https://gateway/ipfs/meta',
      chainStatus: EventChainStatus.FAILED,
      ticketCategories: [],
    });
    writeContractMock.mockRejectedValueOnce(new Error('insufficient funds'));

    await expect(service.retryChainSync(55)).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.FAILED,
    });
  });

  it('throws BadRequestException on category price <= 0 without calling Sepolia or MySQL', async () => {
    const dto = buildDto({
      ticketCategories: JSON.stringify([
        { name: 'Free Pass', price: 0, quota: 10 },
      ]),
    });

    await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('throws BadRequestException on category quota < 1 without calling Sepolia or MySQL', async () => {
    const dto = buildDto({
      ticketCategories: JSON.stringify([
        { name: 'VIP', price: 100000, quota: 0 },
      ]),
    });

    await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('throws BadRequestException on past startDate without calling Sepolia or MySQL', async () => {
    const dto = buildDto({
      startDate: new Date(Date.now() - 60_000).toISOString(),
    });

    await expect(service.create(dto)).rejects.toThrow(BadRequestException);
    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('throws BadRequestException on invalid or non-array ticketCategories JSON without calling Sepolia or MySQL', async () => {
    await expect(
      service.create(buildDto({ ticketCategories: '{not-valid-json' })),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create(buildDto({ ticketCategories: '{"name":"VIP"}' })),
    ).rejects.toThrow(BadRequestException);

    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('throws BadRequestException on maxPerWallet > 1 without calling Sepolia or MySQL', async () => {
    await expect(
      service.create(buildDto({ maxPerWallet: 2 })),
    ).rejects.toThrow(
      new BadRequestException('Batas tiket per dompet maksimal 1'),
    );

    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('throws ForbiddenException when organizer is not ACTIVE (PENDING / SUSPENDED) without calling Sepolia or MySQL', async () => {
    for (const status of ['PENDING', 'SUSPENDED']) {
      dataSource.query.mockResolvedValueOnce([
        { id: 1, status, organization_name: 'Soundfest Organizer' },
      ]);
      await expect(service.create(buildDto())).rejects.toThrow(ForbiddenException);
    }

    expect(writeContractMock).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('uploads poster image and Organizer attribute metadata to Pinata before MySQL & Sepolia and persists gateway URL in Event.imageIpfsCid', async () => {
    const callOrder: string[] = [];
    const uploadedPayloads: string[] = [];
    const mockFile = {
      originalname: 'poster.png',
      mimetype: 'image/png',
      buffer: Buffer.from('fake-png-bytes'),
      size: 14,
    } as Express.Multer.File;

    const configGetSpy = jest
      .spyOn(configServiceMock, 'get')
      .mockImplementation((key: string) => {
        if (key === 'PINATA_JWT') return 'test-pinata-jwt';
        if (key === 'PINATA_GATEWAY') return 'https://teal-odd-tahr-397.mypinata.cloud/';
        return configMap[key];
      });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        callOrder.push('pinata:fetch');
        expect(input).toBe('https://uploads.pinata.cloud/v3/files');
        expect(init?.method).toBe('POST');
        expect(init?.headers).toEqual({
          Authorization: 'Bearer test-pinata-jwt',
        });
        expect(init?.body).toBeInstanceOf(FormData);
        const fileEntry = (init?.body as FormData).get('file');
        if (fileEntry instanceof Blob) {
          uploadedPayloads.push(await fileEntry.text());
        }
        return {
          ok: true,
          json: async () => ({
            data: { cid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi' },
          }),
        } as Response;
      });

    writeContractMock.mockImplementation(
      async (params: { functionName: string }) => {
        callOrder.push(`write:${params.functionName}`);
        return `0x${params.functionName}` as `0x${string}`;
      },
    );
    waitForTransactionReceiptMock.mockImplementation(
      async (params: { hash: string }) => {
        callOrder.push(`receipt:${params.hash}`);
        return { status: 'success', blockNumber: 12345n };
      },
    );
    dataSource.transaction.mockImplementation(
      async (cb: (manager: { save: jest.Mock }) => Promise<unknown>) => {
        callOrder.push('db:transaction');
        return cb({ save: managerSave });
      },
    );

    try {
      const res = await service.create(buildDto(), mockFile);

      const expectedUri =
        'https://teal-odd-tahr-397.mypinata.cloud/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
      expect(res.success).toBe(true);
      expect(res.event.imageIpfsCid).toBe(expectedUri);
      expect(eventRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ imageIpfsCid: expectedUri }),
      );
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const parsedMeta = JSON.parse(uploadedPayloads[1]) as {
        attributes: Array<{ trait_type: string; value: string }>;
      };
      expect(parsedMeta.attributes).toContainEqual({
        trait_type: 'Organizer',
        value: 'Soundfest Organizer',
      });
      expect(callOrder).toEqual([
        'pinata:fetch',
        'pinata:fetch',
        'db:transaction',
        'write:createEvent',
        'receipt:0xcreateEvent',
        'write:setSaleStartTime',
        'receipt:0xsetSaleStartTime',
        'write:addCategory',
        'receipt:0xaddCategory',
        'write:preMint',
        'receipt:0xpreMint',
        'write:addCategory',
        'receipt:0xaddCategory',
        'write:preMint',
        'receipt:0xpreMint',
        'write:preMint',
        'receipt:0xpreMint',
      ]);
    } finally {
      fetchSpy.mockRestore();
      configGetSpy.mockRestore();
    }
  });

  it('throws InternalServerErrorException without calling Sepolia or MySQL when file is provided and PINATA_JWT or PINATA_GATEWAY is missing', async () => {
    const mockFile = {
      originalname: 'poster.png',
      mimetype: 'image/png',
      buffer: Buffer.from('fake-png-bytes'),
      size: 14,
    } as Express.Multer.File;

    const configGetSpy = jest
      .spyOn(configServiceMock, 'get')
      .mockImplementation((key: string) => {
        if (key === 'PINATA_JWT' || key === 'PINATA_GATEWAY') return undefined;
        return configMap[key];
      });
    const fetchSpy = jest.spyOn(global, 'fetch');

    try {
      await expect(service.create(buildDto(), mockFile)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(writeContractMock).not.toHaveBeenCalled();
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(managerSave).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      configGetSpy.mockRestore();
    }
  });

  it('throws InternalServerErrorException without calling Sepolia or MySQL when Pinata upload returns HTTP error', async () => {
    const mockFile = {
      originalname: 'poster.png',
      mimetype: 'image/png',
      buffer: Buffer.from('fake-png-bytes'),
      size: 14,
    } as Express.Multer.File;

    const configGetSpy = jest
      .spyOn(configServiceMock, 'get')
      .mockImplementation((key: string) => {
        if (key === 'PINATA_JWT') return 'test-pinata-jwt';
        if (key === 'PINATA_GATEWAY') return 'teal-odd-tahr-397.mypinata.cloud';
        return configMap[key];
      });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'Pinata upstream error',
    } as Response);

    try {
      await expect(service.create(buildDto(), mockFile)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(writeContractMock).not.toHaveBeenCalled();
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(managerSave).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      configGetSpy.mockRestore();
    }
  });

  it('calls setSaleStartTime once between createEvent and addCategory/preMint loops when saleStartTime is provided', async () => {
    const saleStartIso = new Date(Date.now() + 86_400_000 * 3).toISOString();
    const expectedSaleStartSec = BigInt(Math.floor(new Date(saleStartIso).getTime() / 1000));
    const callLog: Array<{ fn: string; args: unknown[] }> = [];

    writeContractMock.mockImplementation(
      async (params: { functionName: string; args: unknown[] }) => {
        callLog.push({ fn: params.functionName, args: params.args });
        return `0x${params.functionName}` as `0x${string}`;
      },
    );
    waitForTransactionReceiptMock.mockResolvedValue({
      status: 'success',
      blockNumber: 12345n,
    });

    await service.create(buildDto({ saleStartTime: saleStartIso }));

    expect(callLog.map((c) => c.fn)).toEqual([
      'createEvent',
      'setSaleStartTime',
      'addCategory',
      'preMint',
      'addCategory',
      'preMint',
      'preMint',
    ]);
    expect(callLog.filter((c) => c.fn === 'setSaleStartTime')).toHaveLength(1);
    expect(callLog[1].args).toEqual([5n, expectedSaleStartSec]);
    expect(callLog[2].args[1]).toBe(10n);
    expect(callLog[3].args).toEqual([5n, 10n, 40]);
    expect(callLog[4].args[1]).toBe(11n);
    expect(callLog[5].args).toEqual([5n, 11n, 50]);
    expect(callLog[6].args).toEqual([5n, 11n, 10]);
  });

  it('marks event FAILED and throws InternalServerErrorException when setSaleStartTime receipt is reverted', async () => {
    const saleStartIso = new Date(Date.now() + 86_400_000 * 3).toISOString();

    writeContractMock.mockImplementation(
      async (params: { functionName: string }) =>
        `0x${params.functionName}` as `0x${string}`,
    );
    waitForTransactionReceiptMock.mockImplementation(
      async (params: { hash: string }) => ({
        status: params.hash === '0xsetSaleStartTime' ? 'reverted' : 'success',
        blockNumber: 12345n,
      }),
    );

    await expect(
      service.create(buildDto({ saleStartTime: saleStartIso })),
    ).rejects.toThrow(InternalServerErrorException);

    expect(eventRepository.update).toHaveBeenCalledWith(55, {
      chainStatus: EventChainStatus.FAILED,
    });
    expect(writeContractMock).toHaveBeenCalledTimes(2);
  });

  it('computes totalQuota, soldTickets, usedTickets, and checkInRate in findByOrganizer and findOne, and rejects non-owner userId', async () => {
    const eventRow = {
      id: 55,
      onChainEventId: '5',
      eventName: 'Soundfest Jakarta 2027',
      capacity: 100,
      organizersId: 1,
      ticketCategories: [
        { id: '10', name: 'VIP', price: 500000, quota: 40 },
        { id: '11', name: 'Festival', price: 200000, quota: 60 },
      ],
    } as unknown as Event;

    eventRepository.find.mockResolvedValue([eventRow]);
    eventRepository.findOne.mockResolvedValue(eventRow);
    ticketCacheRepository.count
      .mockResolvedValueOnce(20)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(20)
      .mockResolvedValueOnce(5);

    const listResult = await service.findByOrganizer(1);
    expect(listResult).toHaveLength(1);
    expect(listResult[0]).toMatchObject({
      id: 55,
      totalQuota: 100,
      soldTickets: 20,
      usedTickets: 5,
      checkInRate: 25,
    });

    dataSource.query.mockResolvedValueOnce([{ id: 1 }]);
    const singleResult = await service.findOne(55, 99);
    expect(singleResult).toMatchObject({
      id: 55,
      totalQuota: 100,
      soldTickets: 20,
      usedTickets: 5,
      checkInRate: 25,
    });

    dataSource.query.mockResolvedValueOnce([{ id: 2 }]);
    await expect(service.findOne(55, 100)).rejects.toThrow(ForbiddenException);
  });
});

describe('event-chain.domain helpers', () => {
  it('plans pre-mint batches from remaining quota without exceeding batchSize', () => {
    expect(planPreMintBatches(0)).toEqual([]);
    expect(planPreMintBatches(40, 40)).toEqual([]);
    expect(planPreMintBatches(40, 0)).toEqual([40]);
    expect(planPreMintBatches(120, 50)).toEqual([50, 20]);
    expect(planPreMintBatches(125, 0)).toEqual([50, 50, 25]);
  });

  it('normalizes organizer name, gateway URI, metadata payload, and createEvent input', () => {
    expect(normalizeOrganizerName('  Joyland Live  ')).toBe('Joyland Live');
    expect(normalizeOrganizerName('   ')).toBe('Organizer');
    expect(normalizeOrganizerName(undefined)).toBe('Organizer');

    expect(
      formatPinataGatewayUri('bafy123', 'https://my.pinata.cloud/'),
    ).toBe('https://my.pinata.cloud/ipfs/bafy123');
    expect(formatPinataGatewayUri('bafy123')).toBe(
      'https://gateway.pinata.cloud/ipfs/bafy123',
    );

    const meta = buildEventMetadataPayload({
      eventName: 'Joyland',
      venueLocation: 'GBK',
      image: 'https://img',
      category: 'konser musik',
      startDateIso: '2027-05-01T12:00:00.000Z',
      organizerName: 'Joyland Live',
    });
    expect(meta.attributes).toContainEqual({
      trait_type: 'Organizer',
      value: 'Joyland Live',
    });

    const input = buildCreateEventInput({
      onChainEventId: 9n,
      organizerWallet: '0x1111111111111111111111111111111111111111',
      organizerId: 3,
      organizerName: 'Joyland Live',
      eventName: 'Joyland',
      venueLocation: 'GBK',
      startDate: '2027-05-01T12:00:00.000Z',
      maxPerWallet: 1,
      eventURI: 'https://meta',
    });
    expect(input).toEqual({
      eventId: 9n,
      organizer: '0x1111111111111111111111111111111111111111',
      organizerId: 3n,
      organizerName: 'Joyland Live',
      eventName: 'Joyland',
      venueLocation: 'GBK',
      eventTimestamp: 1809172800n,
      maxPerWallet: 1,
      eventURI: 'https://meta',
    });
  });
});
