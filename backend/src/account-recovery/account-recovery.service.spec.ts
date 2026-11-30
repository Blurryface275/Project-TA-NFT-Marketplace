import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { hashNik } from '../common/nik-hash';
import { PasskeyCredential } from '../auth/entities/passkey-credential.entity';
import {
  AccountRecoveryRequest,
  RecoveryStatus,
} from './account-recovery-request.entity';
import { AccountRecoveryService } from './account-recovery.service';

describe('AccountRecoveryService', () => {
  const pepper = 'p'.repeat(32);
  const nik = '3578010101900001';
  const customer = {
    id: 7,
    usersId: 3,
    walletAddress: '0xabc',
    kycRecord: { nikHash: hashNik(nik, pepper), fullName: 'Budi' },
  };

  let requestRepo: any;
  let customerRepo: any;
  let adminRepo: any;
  let manager: any;
  let notifications: any;
  let service: AccountRecoveryService;

  beforeEach(() => {
    requestRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn((d) => d),
      save: jest.fn(async (d) => ({ id: 1, ...d })),
    };
    customerRepo = { findOne: jest.fn().mockResolvedValue(customer) };
    adminRepo = { findOne: jest.fn().mockResolvedValue({ id: 9 }) };
    manager = {
      create: jest.fn((_e, d) => d),
      save: jest.fn(async (d) => d),
      update: jest.fn(),
      delete: jest.fn(),
    };
    notifications = { notify: jest.fn() };
    service = new AccountRecoveryService(
      requestRepo,
      customerRepo,
      adminRepo,
      { transaction: (cb: any) => cb(manager) } as any,
      { get: () => pepper } as any,
      notifications,
    );
  });

  it('creates a PENDING request when the typed NIK matches kyc_records', async () => {
    await expect(service.create(3, nik, 'HP saya hilang')).resolves.toEqual({
      id: 1,
      status: RecoveryStatus.PENDING,
    });
    expect(requestRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ nikMatched: true, status: RecoveryStatus.PENDING }),
    );
  });

  it('records a wrong NIK as REJECTED (counts toward the daily limit) and throws', async () => {
    await expect(
      service.create(3, '3578010101900002', 'HP saya hilang'),
    ).rejects.toThrow(BadRequestException);
    expect(requestRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ nikMatched: false, status: RecoveryStatus.REJECTED }),
    );
  });

  it('blocks new requests after the daily limit', async () => {
    requestRepo.count.mockResolvedValue(3);
    await expect(service.create(3, nik, 'HP saya hilang')).rejects.toThrow(
      'Terlalu banyak',
    );
    expect(requestRepo.save).not.toHaveBeenCalled();
  });

  it('approve revokes every old passkey of the customer', async () => {
    requestRepo.findOne.mockResolvedValue({
      id: 1,
      customersId: 7,
      status: RecoveryStatus.PENDING,
    });
    await service.review(1, 3, 'APPROVE');
    expect(manager.delete).toHaveBeenCalledWith(PasskeyCredential, {
      customersId: 7,
    });
    expect(manager.update).toHaveBeenCalledWith(
      AccountRecoveryRequest,
      { id: 1 },
      expect.objectContaining({ status: RecoveryStatus.APPROVED, reviewedBy: 9 }),
    );
  });

  it('only active admins can review', async () => {
    adminRepo.findOne.mockResolvedValue(null);
    await expect(service.review(1, 3, 'APPROVE')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('new passkey needs an APPROVED request and keeps the wallet address', async () => {
    await expect(
      service.registerNewPasskey(3, '1', '2', 'cred'),
    ).rejects.toThrow(BadRequestException);

    requestRepo.findOne.mockResolvedValue({ id: 1, status: RecoveryStatus.APPROVED });
    const res = await service.registerNewPasskey(3, '1', '2', 'cred');
    expect(res.walletAddress).toBe('0xabc');
    expect(manager.update).toHaveBeenCalledWith(
      AccountRecoveryRequest,
      { id: 1 },
      { status: RecoveryStatus.COMPLETED },
    );
  });
});
