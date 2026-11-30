import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Notification, NotificationType } from './entities/notification.entity';
import { Customer } from '../customers/entities/customer.entity';

export type NotificationTarget =
  | { userId: number }
  | { customerId: number }
  | { wallet: string };

export type NotificationInput = {
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
  referenceId?: string | number | null;
};

const PAGE_SIZE = 20;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
    @InjectRepository(Customer)
    private readonly customerRepo: Repository<Customer>,
  ) {}

  // Dipanggil SETELAH status final tersimpan. Tidak di-await dan tidak pernah melempar error,
  // jadi kegagalan notifikasi tidak bisa membatalkan pembayaran, minting, atau resale.
  notify(target: NotificationTarget, input: NotificationInput): void {
    void this.create(target, input).catch((err) =>
      this.logger.error(
        `Gagal menyimpan notifikasi ${input.type}: ${err?.message ?? err}`,
      ),
    );
  }

  async create(
    target: NotificationTarget,
    input: NotificationInput,
  ): Promise<boolean> {
    const userId = await this.resolveUserId(target);
    if (!userId) return false;
    // INSERT IGNORE: duplikat (users_id, type, reference_id) dari webhook ganda diabaikan
    const result = await this.notificationRepo
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values({
        usersId: userId,
        type: input.type,
        title: input.title,
        message: input.message,
        link: input.link ?? null,
        referenceId:
          input.referenceId == null ? null : String(input.referenceId),
      })
      .orIgnore()
      .execute();
    return (result.raw?.affectedRows ?? 1) > 0;
  }

  async list(userId: number, page = 1) {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const [items, total] = await this.notificationRepo.findAndCount({
      where: { usersId: userId },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (safePage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });
    const unread = await this.unreadCount(userId);
    return { items, total, unread, page: safePage, pageSize: PAGE_SIZE };
  }

  unreadCount(userId: number) {
    return this.notificationRepo.count({
      where: { usersId: userId, isRead: false },
    });
  }

  // Filter users_id wajib ada supaya pengguna tidak bisa menandai notifikasi milik orang lain
  async markRead(userId: number, ids: number[]) {
    const cleanIds = (Array.isArray(ids) ? ids : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
    if (!Number.isInteger(userId) || cleanIds.length === 0) {
      return { updated: 0 };
    }
    const result = await this.notificationRepo.update(
      { id: In(cleanIds), usersId: userId, isRead: false },
      { isRead: true, readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async markAllRead(userId: number) {
    if (!Number.isInteger(userId)) return { updated: 0 };
    const result = await this.notificationRepo.update(
      { usersId: userId, isRead: false },
      { isRead: true, readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  private async resolveUserId(
    target: NotificationTarget,
  ): Promise<number | null> {
    if ('userId' in target) return target.userId;
    const customer =
      'customerId' in target
        ? await this.customerRepo.findOne({ where: { id: target.customerId } })
        : await this.customerRepo.findOne({
            where: { walletAddress: target.wallet.trim().toLowerCase() },
          });
    return customer?.usersId ?? null;
  }
}
