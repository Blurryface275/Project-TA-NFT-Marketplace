import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AdminsService } from './admins.service';

describe('AdminsService', () => {
  let adminRepo: { findOne: jest.Mock; find: jest.Mock; update: jest.Mock };
  let userRepo: { exists: jest.Mock };
  let manager: { save: jest.Mock };
  let service: AdminsService;

  beforeEach(() => {
    adminRepo = {
      // Panggilan pertama = admin yang sedang login (aktif, id 1)
      findOne: jest.fn().mockResolvedValue({ id: 1, usersId: 10, isActive: true }),
      find: jest.fn(),
      update: jest.fn(),
    };
    userRepo = { exists: jest.fn().mockResolvedValue(false) };
    manager = {
      save: jest
        .fn()
        .mockImplementationOnce(async (_e, u) => ({ id: 50, ...u }))
        .mockImplementationOnce(async (_e, a) => ({ id: 2, ...a })),
    };
    const dataSource = { transaction: jest.fn((cb) => cb(manager)) };
    service = new AdminsService(adminRepo as never, userRepo as never, dataSource as never);
  });

  it('forbids non-admin or inactive admin callers', async () => {
    adminRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.list(99)).rejects.toThrow(ForbiddenException);
  });

  it('creates a verified user + active admin with a hashed password', async () => {
    const res = await service.create(10, 'Sari Admin', 'Sari@Example.com', 'kopi susu gula aren 2026!');
    expect(res).toMatchObject({ id: 2, email: 'sari@example.com', isActive: true });
    const savedUser = manager.save.mock.calls[0][1];
    expect(savedUser.isEmailVerified).toBe(true);
    expect(savedUser.password).not.toBe('kopi susu gula aren 2026!');
  });

  it('rejects a used email and a weak password', async () => {
    userRepo.exists.mockResolvedValueOnce(true);
    await expect(service.create(10, 'A', 'dup@example.com', 'kopi susu gula aren 2026!')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.create(10, 'Budi', 'b@example.com', 'Password123!')).rejects.toThrow(BadRequestException);
  });

  it('cannot deactivate itself, but can deactivate another admin', async () => {
    await expect(service.setActive(10, 1, false)).rejects.toThrow(BadRequestException);

    adminRepo.findOne
      .mockResolvedValueOnce({ id: 1, usersId: 10, isActive: true })
      .mockResolvedValueOnce({ id: 2, usersId: 20, isActive: true });
    await expect(service.setActive(10, 2, false)).resolves.toEqual({ id: 2, isActive: false });
    expect(adminRepo.update).toHaveBeenCalledWith({ id: 2 }, { isActive: false });
  });
});
