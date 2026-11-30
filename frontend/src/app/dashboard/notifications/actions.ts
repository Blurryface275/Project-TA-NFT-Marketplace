"use server";

import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";

export type NotificationItem = {
  id: number;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
};

export type NotificationPage = {
  items: NotificationItem[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
};

// userId selalu diambil dari session di server, bukan dari parameter klien
async function currentUserId(): Promise<number | null> {
  const session = await getSession();
  const id = Number(session?.userId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function getNotificationsAction(
  page = 1,
): Promise<NotificationPage | null> {
  const userId = await currentUserId();
  if (!userId) return null;
  try {
    const res = await backendFetch(
      `/api/notifications/${userId}?page=${Math.max(1, Math.floor(page) || 1)}`,
      { cache: "no-store" },
    );
    return res.ok ? await res.json() : null;
  } catch (err) {
    console.error("[NOTIFICATIONS] Gagal mengambil notifikasi:", err);
    return null;
  }
}

export async function getUnreadCountAction(): Promise<number> {
  const userId = await currentUserId();
  if (!userId) return 0;
  try {
    const res = await backendFetch(
      `/api/notifications/unread-count/${userId}`,
      { cache: "no-store" },
    );
    if (!res.ok) return 0;
    const data = await res.json();
    return Number(data.unread) || 0;
  } catch {
    return 0;
  }
}

async function postRead(path: string, body: object): Promise<boolean> {
  const userId = await currentUserId();
  if (!userId) return false;
  try {
    const res = await backendFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, userId }),
    });
    return res.ok;
  } catch (err) {
    console.error("[NOTIFICATIONS] Gagal menandai dibaca:", err);
    return false;
  }
}

export async function markNotificationsReadAction(
  ids: number[],
): Promise<boolean> {
  return postRead("/api/notifications/read", { ids });
}

export async function markAllNotificationsReadAction(): Promise<boolean> {
  return postRead("/api/notifications/read-all", {});
}
