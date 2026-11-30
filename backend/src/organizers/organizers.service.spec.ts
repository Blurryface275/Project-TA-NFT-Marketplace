import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as fsp from 'fs/promises';
import { OrganizersService, isAllowedDocument } from './organizers.service';
import { OrganizerStatus, OrganizerType } from './entities/organizer.entity';
import { OrganizerDocument } from './entities/organizer-document.entity';
import { hashNpwp } from '../common/npwp-hash';

process.env.NPWP_HASH_PEPPER = 'test-npwp-pepper-0123456789abcdef0123456789';

jest.mock('fs/promises', () => ({
  mkdir: jest.fn().mockResolvedValue(undefined),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
}));

const pdf = (name = 'doc.pdf') =>
  ({ originalname: name, mimetype: 'application/pdf', size: 10, buffer: Buffer.from('%PDF-1.7 test') }) as Express.Multer.File;

describe('OrganizersService', () => {
  let service: OrganizersService;
  let organizerRepo: { findOne: jest.Mock; update: jest.Mock };
  let documentRepo: { findOne: jest.Mock };
  let adminRepo: { findOne: jest.Mock; exists: jest.Mock };
  let userRepo: { findOne: jest.Mock };
  let manager: { save: jest.Mock; insert: jest.Mock; update: jest.Mock; find: jest.Mock; delete: jest.Mock };
  let dataSource: { transaction: jest.Mock };
  let mailService: { sendOrganizerDecisionEmail: jest.Mock };

  const applyDto = {
    userId: 7,
    organizerType: OrganizerType.BUSINESS,
    organizationName: 'PT Suara Nusantara',
    nib: '1234567890123',
    npwp: '123456789012345',
    phone: '081234567890',
    address: 'Jl. Raya Darmo 1, Surabaya',
  };
  const applyFiles = { aktaFile: [pdf('akta.pdf')], npwpFile: [pdf('npwp.pdf')], ktpFile: [pdf('ktp.pdf')] };

  beforeEach(() => {
    jest.clearAllMocks();
    organizerRepo = { findOne: jest.fn().mockResolvedValue(null), update: jest.fn() };
    documentRepo = { findOne: jest.fn() };
    adminRepo = { findOne: jest.fn().mockResolvedValue({ id: 1, usersId: 1 }), exists: jest.fn().mockResolvedValue(false) };
    userRepo = { findOne: jest.fn().mockResolvedValue({ id: 7, isEmailVerified: true }) };
    manager = {
      save: jest.fn().mockResolvedValue({ id: 4, status: OrganizerStatus.PENDING }),
      insert: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      find: jest.fn().mockResolvedValue([{ filePath: 'a.pdf' }, { filePath: 'b.pdf' }]),
      delete: jest.fn(),
    };
    dataSource = { transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)) };
    mailService = { sendOrganizerDecisionEmail: jest.fn() };
    service = new OrganizersService(
      organizerRepo as never,
      documentRepo as never,
      adminRepo as never,
      userRepo as never,
      dataSource as never,
      mailService as never,
    );
  });

  it('isAllowedDocument rejects a file whose bytes do not match its mimetype', () => {
    expect(isAllowedDocument(pdf())).toBe(true);
    expect(isAllowedDocument({ ...pdf(), buffer: Buffer.from('<html>') } as Express.Multer.File)).toBe(false);
    expect(isAllowedDocument({ ...pdf(), mimetype: 'text/html' } as Express.Multer.File)).toBe(false);
  });

  describe('apply', () => {
    it('saves a PENDING organizer and its 3 documents under random file names', async () => {
      const res = await service.apply(applyDto, applyFiles);

      expect(res).toEqual({ id: 4, status: OrganizerStatus.PENDING });
      expect(manager.save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          usersId: 7,
          status: OrganizerStatus.PENDING,
          nib: '1234567890123',
          npwpHash: hashNpwp('123456789012345', process.env.NPWP_HASH_PEPPER),
          npwpLast4: '2345',
        }),
      );
      // NPWP asli tidak ikut disimpan
      expect(JSON.stringify(manager.save.mock.calls[0][1])).not.toContain('123456789012345');
      const docs = manager.insert.mock.calls[0][1];
      expect(docs).toHaveLength(3);
      for (const d of docs) expect(d.filePath).toMatch(/^[0-9a-f-]{36}\.pdf$/);
      expect(fsp.writeFile).toHaveBeenCalledTimes(3);
    });

    it('rejects when the user already has a PENDING application', async () => {
      organizerRepo.findOne.mockResolvedValueOnce({ id: 4, status: OrganizerStatus.PENDING });
      await expect(service.apply(applyDto, applyFiles)).rejects.toThrow(ConflictException);
      expect(fsp.writeFile).not.toHaveBeenCalled();
    });

    it('rejects a duplicate NIB/NPWP used by another non-rejected organizer', async () => {
      organizerRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 9 });
      await expect(service.apply(applyDto, applyFiles)).rejects.toThrow(ConflictException);
      expect(fsp.writeFile).not.toHaveBeenCalled();
    });

    it('requires akta for a business and rejects unverified email', async () => {
      await expect(service.apply(applyDto, { ...applyFiles, aktaFile: undefined })).rejects.toThrow(BadRequestException);
      userRepo.findOne.mockResolvedValueOnce({ id: 7, isEmailVerified: false });
      await expect(service.apply(applyDto, applyFiles)).rejects.toThrow(ForbiddenException);
    });

    it('rejects a customer (buyer) account: organizer accounts are registered separately', async () => {
      userRepo.findOne.mockResolvedValueOnce({ id: 7, isEmailVerified: true, customer: { id: 3 } });
      await expect(service.apply(applyDto, applyFiles)).rejects.toThrow(ForbiddenException);
      expect(fsp.writeFile).not.toHaveBeenCalled();
    });

    it('deletes written files when the DB transaction fails', async () => {
      dataSource.transaction.mockRejectedValueOnce(new Error('db down'));
      await expect(service.apply(applyDto, applyFiles)).rejects.toThrow('db down');
      expect(fsp.unlink).toHaveBeenCalledTimes(3);
    });
  });

  describe('review', () => {
    it('forbids non-admin users', async () => {
      adminRepo.findOne.mockResolvedValueOnce(null);
      await expect(service.review(4, { adminUserId: 99, decision: 'APPROVE' })).rejects.toThrow(ForbiddenException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('requires a rejection reason of at least 10 characters', async () => {
      await expect(service.review(4, { adminUserId: 1, decision: 'REJECT', reason: 'jelek' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects when the application is no longer PENDING (another admin decided first)', async () => {
      manager.update.mockResolvedValueOnce({ affected: 0 });
      await expect(service.review(4, { adminUserId: 1, decision: 'APPROVE' })).rejects.toThrow(ConflictException);
      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('approves only a PENDING row, deletes documents and files, then emails the applicant', async () => {
      organizerRepo.findOne.mockResolvedValueOnce({
        id: 4,
        organizationName: 'PT Suara',
        user: { email: 'eo@example.com', name: 'EO' },
      });

      const res = await service.review(4, { adminUserId: 1, decision: 'APPROVE' });

      expect(res).toEqual({ id: 4, status: OrganizerStatus.ACTIVE });
      expect(manager.update).toHaveBeenCalledWith(
        expect.anything(),
        { id: 4, status: OrganizerStatus.PENDING },
        expect.objectContaining({ status: OrganizerStatus.ACTIVE, verifiedBy: 1 }),
      );
      expect(manager.delete).toHaveBeenCalledWith(OrganizerDocument, { organizersId: 4 });
      expect(fsp.unlink).toHaveBeenCalledTimes(2);
      expect(mailService.sendOrganizerDecisionEmail).toHaveBeenCalledWith('eo@example.com', 'EO', 'PT Suara', true, undefined);
    });
  });

  it('getDocument looks the document up scoped to its organizer', async () => {
    documentRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.getDocument(1, 4, 77)).rejects.toThrow('Dokumen tidak ditemukan.');
    expect(documentRepo.findOne).toHaveBeenCalledWith({ where: { id: 77, organizersId: 4 } });
  });

  it('setActive only suspends ACTIVE organizers', async () => {
    organizerRepo.update.mockResolvedValueOnce({ affected: 0 });
    await expect(service.setActive(4, 1, false)).rejects.toThrow(ConflictException);
    expect(organizerRepo.update).toHaveBeenCalledWith(
      { id: 4, status: OrganizerStatus.ACTIVE },
      { status: OrganizerStatus.SUSPENDED },
    );
  });
});
