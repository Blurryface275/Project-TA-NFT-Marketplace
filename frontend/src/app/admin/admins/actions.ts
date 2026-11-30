"use server";

import { revalidatePath } from "next/cache";
import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { backendMessage } from "@/lib/organizer";

export type AdminAccountState = { success?: boolean; message?: string };

// Kirim permintaan ke backend atas nama admin yang sedang login
async function sendAsAdmin(
  path: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
  successMessage: string,
): Promise<AdminAccountState> {
  const session = await getSession();
  if (!session?.userId || session.role !== "ADMIN") {
    return { message: "Akses ditolak: hanya admin." };
  }

  try {
    const res = await backendFetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, adminUserId: Number(session.userId) }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { message: backendMessage(data, "Aksi gagal diproses.") };
  } catch (error) {
    console.error("❌ [Kelola Admin] Gagal menghubungi backend:", error);
    return { message: "Gagal menghubungi server backend." };
  }

  revalidatePath("/admin/admins");
  return { success: true, message: successMessage };
}

export async function createAdminAction(
  _prev: AdminAccountState,
  formData: FormData,
): Promise<AdminAccountState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (name.length < 2) return { message: "Nama minimal 2 karakter." };
  if (!email.includes("@")) return { message: "Format email tidak valid." };
  // Aturan password lengkap (15–64 karakter, angka, simbol, daftar password umum) dicek di backend
  if (password.length < 15) return { message: "Password minimal 15 karakter." };

  return sendAsAdmin(
    "/api/admin/admins",
    "POST",
    { name, email, password },
    `Admin ${email} ditambahkan. Berikan password awal secara langsung, jangan lewat chat publik.`,
  );
}

export async function setAdminActiveAction(
  _prev: AdminAccountState,
  formData: FormData,
): Promise<AdminAccountState> {
  const id = Number(formData.get("adminId"));
  const active = formData.get("active") === "true";
  if (!Number.isInteger(id) || id <= 0) return { message: "ID admin tidak valid." };

  return sendAsAdmin(
    `/api/admin/admins/${id}/active`,
    "PATCH",
    { active },
    active ? "Admin diaktifkan kembali." : "Admin dinonaktifkan dan tidak bisa masuk lagi.",
  );
}
