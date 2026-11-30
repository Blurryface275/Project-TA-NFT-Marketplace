"use client";

import { NotificationItem } from "./actions";

const timeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

// Satu baris notifikasi, dipakai di dropdown lonceng dan halaman /dashboard/notifications
export default function NotificationRow({
  item,
  onOpen,
  compact = false,
}: {
  item: NotificationItem;
  onOpen: (item: NotificationItem) => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={`w-full text-left flex gap-3 px-4 py-3 transition hover:bg-stone-100 ${
        item.isRead ? "" : "bg-[#FFF5F2]"
      }`}
    >
      <span
        aria-hidden
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
          item.isRead ? "bg-transparent" : "bg-[#FF5A36]"
        }`}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[#171717]">
          {item.title}
          {!item.isRead && <span className="sr-only"> (belum dibaca)</span>}
        </span>
        <span
          className={`block text-sm text-[#736E65] ${compact ? "line-clamp-2" : ""}`}
        >
          {item.message}
        </span>
        <span className="block text-xs text-stone-400 mt-1">
          {timeFormat.format(new Date(item.createdAt))}
        </span>
      </span>
    </button>
  );
}
