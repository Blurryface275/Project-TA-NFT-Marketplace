"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import NotificationRow from "./NotificationRow";
import {
  NotificationItem,
  NotificationPage,
  getNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationsReadAction,
} from "./actions";

export default function NotificationsList({
  initial,
}: {
  initial: NotificationPage;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [pending, startTransition] = useTransition();
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  const goTo = (page: number) =>
    startTransition(async () => {
      const next = await getNotificationsAction(page);
      if (next) setData(next);
    });

  const openItem = async (item: NotificationItem) => {
    if (!item.isRead) await markNotificationsReadAction([item.id]);
    if (item.link) {
      router.push(item.link);
    } else {
      setData((d) => ({
        ...d,
        unread: item.isRead ? d.unread : Math.max(0, d.unread - 1),
        items: d.items.map((n) =>
          n.id === item.id ? { ...n, isRead: true } : n,
        ),
      }));
    }
  };

  const readAll = () =>
    startTransition(async () => {
      if (await markAllNotificationsReadAction()) {
        setData((d) => ({
          ...d,
          unread: 0,
          items: d.items.map((n) => ({ ...n, isRead: true })),
        }));
      }
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[#736E65]">
          {data.unread > 0
            ? `${data.unread} notifikasi belum dibaca`
            : "Semua notifikasi sudah dibaca"}
        </p>
        {data.unread > 0 && (
          <button
            type="button"
            onClick={readAll}
            disabled={pending}
            className="text-sm font-semibold text-[#FF5A36] hover:underline disabled:opacity-50"
          >
            Tandai semua dibaca
          </button>
        )}
      </div>

      <div className="rounded-xl border border-black/[0.08] bg-white overflow-hidden divide-y divide-black/[0.04]">
        {data.items.length === 0 ? (
          <p className="px-4 py-10 text-sm text-center text-[#736E65]">
            Belum ada notifikasi. Kabar pembelian, resale, dan pemakaian tiket
            akan muncul di sini.
          </p>
        ) : (
          data.items.map((item) => (
            <NotificationRow key={item.id} item={item} onOpen={openItem} />
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button
            type="button"
            onClick={() => goTo(data.page - 1)}
            disabled={pending || data.page <= 1}
            className="px-3 py-1.5 rounded-lg border border-black/[0.08] disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span className="text-[#736E65]">
            Halaman {data.page} dari {totalPages}
          </span>
          <button
            type="button"
            onClick={() => goTo(data.page + 1)}
            disabled={pending || data.page >= totalPages}
            className="px-3 py-1.5 rounded-lg border border-black/[0.08] disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      )}
    </div>
  );
}
