"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import {
  NotificationItem,
  getNotificationsAction,
  getUnreadCountAction,
  markAllNotificationsReadAction,
  markNotificationsReadAction,
} from "@/app/dashboard/notifications/actions";
import NotificationRow from "@/app/dashboard/notifications/NotificationRow";

const POLL_MS = 30_000;

export default function NavbarNotificationBell() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async () => {
    setUnread(await getUnreadCountAction());
  }, []);

  // Polling jumlah belum dibaca; berhenti saat tab tidak terlihat
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refreshCount();
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refreshCount]);

  // Tutup dropdown saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      const data = await getNotificationsAction(1);
      setItems(data?.items.slice(0, 5) ?? []);
      if (data) setUnread(data.unread);
    }
  };

  const openItem = async (item: NotificationItem) => {
    setOpen(false);
    if (!item.isRead) {
      setUnread((n) => Math.max(0, n - 1));
      await markNotificationsReadAction([item.id]);
    }
    router.push(item.link || "/dashboard/notifications");
  };

  const readAll = async () => {
    if (await markAllNotificationsReadAction()) {
      setUnread(0);
      setItems((list) => list?.map((n) => ({ ...n, isRead: true })) ?? null);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={
          unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"
        }
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-[#736E65] hover:text-[#171717] hover:bg-stone-200/50 transition"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF5A36] text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 rounded-xl border border-black/[0.08] bg-white shadow-lg overflow-hidden z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-black/[0.06]">
            <span className="text-sm font-bold text-[#171717]">Notifikasi</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={readAll}
                className="text-xs font-semibold text-[#FF5A36] hover:underline"
              >
                Tandai semua dibaca
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-black/[0.04]">
            {items === null ? (
              <p className="px-4 py-6 text-sm text-center text-[#736E65]">
                Memuat...
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-center text-[#736E65]">
                Belum ada notifikasi.
              </p>
            ) : (
              items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  onOpen={openItem}
                  compact
                />
              ))
            )}
          </div>
          <Link
            href="/dashboard/notifications"
            onClick={() => setOpen(false)}
            className="block px-4 py-3 text-center text-sm font-semibold text-[#171717] border-t border-black/[0.06] hover:bg-stone-50"
          >
            Lihat semua
          </Link>
        </div>
      )}
    </div>
  );
}
