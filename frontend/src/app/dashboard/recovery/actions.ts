"use server";

import { revalidatePath } from "next/cache";
import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { backendMessage } from "@/lib/organizer";

export type RecoveryStatus = "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED";

export type RecoveryInfo = {
  walletActive: boolean;
  request: {
    id: number;
    status: RecoveryStatus;
    reason: string;
    reviewNote: string | null;
    createdAt: string;
    reviewedAt: string | null;
  } | null;
};

export type RecoveryFormState = { success?: boolean; message?: string };

export async function getRecoveryInfo(): Promise<{ info: RecoveryInfo | null; error?: string }> {
  const session = await getSession();
  if (!session?.userId) return { info: null, error: "Sesi tidak ditemukan. Silakan login kembali." };
  try {
    const res = await backendFetch(
      `/api/account-recovery/me?userId=${encodeURIComponent(String(session.userId))}`,
      { cache: "no-store" },
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) return { info: null, error: backendMessage(data, "Gagal memuat status pemulihan.") };
    return { info: data as RecoveryInfo };
  } catch {
    return { info: null, error: "Gagal menghubungi server backend." };
  }
}

export async function createRecoveryAction(
  _prev: RecoveryFormState,
  formData: FormData,
): Promise<RecoveryFormState> {
  const session = await getSession();
  if (!session?.userId) return { message: "Sesi tidak ditemukan. Silakan login kembali." };

  const nik = String(formData.get("nik") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^\d{16}$/.test(nik)) return { message: "NIK wajib 16 digit angka sesuai KTP." };
  if (reason.length < 10) return { message: "Ceritakan alasannya minimal 10 karakter." };

  try {
    const res = await backendFetch("/api/account-recovery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: Number(session.userId), nik, reason }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { message: backendMessage(data, "Permintaan gagal dikirim.") };
  } catch {
    return { message: "Gagal menghubungi server backend." };
  }

  revalidatePath("/dashboard/recovery");
  return { success: true, message: "Permintaan terkirim. Admin akan memeriksanya." };
}

export async function registerRecoveryPasskeyAction(input: {
  pubX: string;
  pubY: string;
  credentialId: string;
}): Promise<RecoveryFormState> {
  const session = await getSession();
  if (!session?.userId) return { message: "Sesi tidak ditemukan. Silakan login kembali." };

  try {
    const res = await backendFetch("/api/account-recovery/passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: Number(session.userId), ...input }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { message: backendMessage(data, "Gagal mendaftarkan passkey baru.") };
    revalidatePath("/dashboard/recovery");
    return { success: true, message: data?.message || "Passkey baru terdaftar." };
  } catch {
    return { message: "Gagal menghubungi server backend." };
  }
}
