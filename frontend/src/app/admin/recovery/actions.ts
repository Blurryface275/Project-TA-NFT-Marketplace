"use server";

import { revalidatePath } from "next/cache";
import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { backendMessage } from "@/lib/organizer";

export type RecoveryReviewState = { success?: boolean; message?: string };

export async function reviewRecoveryAction(
  _prev: RecoveryReviewState,
  formData: FormData,
): Promise<RecoveryReviewState> {
  const session = await getSession();
  if (!session?.userId || session.role !== "ADMIN") return { message: "Akses ditolak: hanya admin." };

  const id = Number(formData.get("requestId"));
  const action = formData.get("action");
  const note = String(formData.get("note") ?? "").trim();
  if (!Number.isInteger(id) || id <= 0) return { message: "ID permintaan tidak valid." };
  if (action !== "APPROVE" && action !== "REJECT") return { message: "Aksi tidak valid." };
  if (action === "REJECT" && note.length < 5) return { message: "Tulis alasan penolakan." };

  try {
    const res = await backendFetch(`/api/admin/account-recovery/${id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminUserId: Number(session.userId), action, note: note || undefined }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { message: backendMessage(data, "Aksi gagal diproses.") };
  } catch {
    return { message: "Gagal menghubungi server backend." };
  }

  revalidatePath("/admin/recovery");
  return {
    success: true,
    message: action === "APPROVE" ? "Disetujui. Passkey lama pengguna dicabut." : "Permintaan ditolak.",
  };
}
