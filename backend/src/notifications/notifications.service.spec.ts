import { In } from 'typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationType } from './entities/notification.entity';

describe('NotificationsService', () => {
  let execute: jest.Mock;
  let values: jest.Mock;
  let notificationRepo: any;
  let customerRepo: any;
  let service: NotificationsService;

  beforeEach(() => {
    execute = jest.fn().mockResolvedValue({ raw: { affectedRows: 1 } });
    values = jest.fn();
    const qb: any = {
      insert: () => qb,
      into: () => qb,
      values: (v: unknown) => {
        values(v);
        return qb;
      },
      orIgnore: () => qb,
      execute,
    };
    notificationRepo = {
      createQueryBuilder: jest.fn(() => qb),
      update: jest.fn().mockResolvedValue({ affected: 2 }),
      count: jest.fn().mockResolvedValue(3),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    customerRepo = { findOne: jest.fn() };
    service = new NotificationsService(notificationRepo, customerRepo);
  });

  const input = {
    type: NotificationType.PURCHASE_SUCCESS,
    title: 'ok',
    message: 'ok',
    referenceId: 'order-1',
  };

  it('resolves the owning user from a wallet (lowercased) before inserting', async () => {
    customerRepo.findOne.mockResolvedValue({ usersId: 7 });
    await expect(service.create({ wallet: ' 0xABC ' }, input)).resolves.toBe(
      true,
    );
    expect(customerRepo.findOne).toHaveBeenCalledWith({
      where: { walletAddress: '0xabc' },
    });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ usersId: 7, referenceId: 'order-1' }),
    );
  });

  it('skips the insert when the wallet has no customer', async () => {
    customerRepo.findOne.mockResolvedValue(null);
    await expect(service.create({ wallet: '0xdead' }, input)).resolves.toBe(
      false,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('reports a duplicate (INSERT IGNORE affected 0) as not created', async () => {
    execute.mockResolvedValue({ raw: { affectedRows: 0 } });
    await expect(service.create({ userId: 1 }, input)).resolves.toBe(false);
  });

  it('notify never throws even when the database fails', async () => {
    execute.mockRejectedValue(new Error('db down'));
    expect(() => service.notify({ userId: 1 }, input)).not.toThrow();
    await new Promise((r) => setImmediate(r));
  });

  it('markRead only touches unread rows owned by that user', async () => {
    await service.markRead(5, [1, '2' as any, -3, 'x' as any]);
    expect(notificationRepo.update).toHaveBeenCalledWith(
      { id: In([1, 2]), usersId: 5, isRead: false },
      expect.objectContaining({ isRead: true }),
    );
  });

  it('markRead with no valid ids does nothing', async () => {
    await expect(service.markRead(5, [])).resolves.toEqual({ updated: 0 });
    expect(notificationRepo.update).not.toHaveBeenCalled();
  });

  it('markAllRead rejects a non-integer userId instead of updating every row', async () => {
    await expect(service.markAllRead(NaN)).resolves.toEqual({ updated: 0 });
    expect(notificationRepo.update).not.toHaveBeenCalled();
  });
});
