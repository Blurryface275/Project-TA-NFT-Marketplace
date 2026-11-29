"use server";

import { revalidatePath } from "next/cache";
import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { backendMessage } from "@/lib/organizer";

export type AdminActionState = { success?: boolean; message?: string };

// Kirim PATCH ke backend atas nama admin yang sedang login
async function patchAsAdmin(
  path: string,
  body: Record<string, unknown>,
  successMessage: string,
  organizerId: number,
): Promise<AdminActionState> {
  const session = await getSession();
  if (!session?.userId || session.role !== "ADMIN") {
    return { message: "Akses ditolak: hanya admin." };
  }

  try {
    const res = await backendFetch(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, adminUserId: Number(session.userId) }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { message: backendMessage(data, "Aksi gagal diproses.") };
  } catch (error) {
    console.error("❌ [Admin Organizer] Gagal menghubungi backend:", error);
    return { message: "Gagal menghubungi server backend." };
  }

  revalidatePath("/admin/organizers");
  revalidatePath(`/admin/organizers/${organizerId}`);
  return { success: true, message: successMessage };
}

export async function reviewOrganizerAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const id = Number(formData.get("organizerId"));
  const decision = formData.get("decision");
  const reason = String(formData.get("reason") ?? "").trim();

  if (!Number.isInteger(id) || id <= 0) return { message: "ID organizer tidak valid." };
  if (decision !== "APPROVE" && decision !== "REJECT") return { message: "Keputusan tidak valid." };
  if (decision === "REJECT" && reason.length < 10) {
    return { message: "Tulis alasan penolakan minimal 10 karakter supaya pemohon bisa memperbaiki." };
  }

  return patchAsAdmin(
    `/api/admin/organizers/${id}/review`,
    { decision, reason: decision === "REJECT" ? reason : undefined },
    decision === "APPROVE" ? "Organizer disetujui. Email pemberitahuan dikirim." : "Pengajuan ditolak. Email pemberitahuan dikirim.",
    id,
  );
}

export async function setOrganizerActiveAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const id = Number(formData.get("organizerId"));
  const action = formData.get("action");
  if (!Number.isInteger(id) || id <= 0) return { message: "ID organizer tidak valid." };
  if (action !== "suspend" && action !== "reactivate") return { message: "Aksi tidak valid." };

  return patchAsAdmin(
    `/api/admin/organizers/${id}/${action}`,
    {},
    action === "suspend" ? "Organizer ditangguhkan." : "Organizer diaktifkan kembali.",
    id,
  );
}
