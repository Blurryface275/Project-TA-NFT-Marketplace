"use server";

import { revalidatePath } from "next/cache";
import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { backendMessage } from "@/lib/organizer";

export type ApplyState = {
  success?: boolean;
  message?: string;
  errors?: Record<string, string>;
};

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"];

function checkFile(file: FormDataEntryValue | null, label: string): string | null {
  if (!(file instanceof File) || file.size === 0) return `${label} wajib diunggah.`;
  if (!ALLOWED_MIME.includes(file.type)) return `${label} harus PDF, JPG, atau PNG.`;
  if (file.size > MAX_FILE_SIZE) return `${label} maksimal 5 MB.`;
  return null;
}

export async function applyOrganizerAction(
  _prev: ApplyState,
  formData: FormData,
): Promise<ApplyState> {
  const session = await getSession();
  if (!session?.userId || session.role !== "ORGANIZER_PENDING") {
    return { message: "Hanya akun penyelenggara yang belum disetujui yang bisa mengajukan diri." };
  }

  // Validasi awal supaya pengguna cepat dapat umpan balik. Backend tetap wajib memvalidasi ulang.
  const type = formData.get("organizerType");
  const errors: Record<string, string> = {};
  const text = (key: string) => String(formData.get(key) ?? "").trim();

  if (type !== "INDIVIDUAL" && type !== "BUSINESS") errors.organizerType = "Pilih jenis organizer.";
  if (text("organizationName").length < 3) errors.organizationName = "Nama minimal 3 karakter.";
  if (!/^\d{15,16}$/.test(text("npwp"))) errors.npwp = "NPWP harus 15 atau 16 digit angka.";
  if (text("address").length < 10) errors.address = "Alamat terlalu pendek.";
  if (!/^(\+62|0)\d{8,13}$/.test(text("phone"))) errors.phone = "Nomor telepon tidak valid.";

  const npwpErr = checkFile(formData.get("npwpFile"), "Kartu NPWP");
  if (npwpErr) errors.npwpFile = npwpErr;
  const ktpErr = checkFile(formData.get("ktpFile"), "KTP penanggung jawab");
  if (ktpErr) errors.ktpFile = ktpErr;

  if (type === "BUSINESS") {
    if (!/^\d{13}$/.test(text("nib"))) errors.nib = "NIB harus 13 digit angka.";
    const aktaErr = checkFile(formData.get("aktaFile"), "Akta / NIB");
    if (aktaErr) errors.aktaFile = aktaErr;
  } else {
    // Perorangan tidak punya NIB dan akta
    formData.delete("nib");
    formData.delete("aktaFile");
  }

  if (Object.keys(errors).length > 0) {
    return { errors, message: "Periksa lagi isian yang ditandai." };
  }

  // userId diambil dari sesi yang ditandatangani, bukan dari form browser
  formData.set("userId", String(session.userId));

  try {
    const res = await backendFetch("/api/organizers/apply", { method: "POST", body: formData });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { message: backendMessage(data, "Pengajuan gagal dikirim.") };
    }
  } catch (error) {
    console.error("❌ [Organizer Apply] Gagal menghubungi backend:", error);
    return { message: "Gagal menghubungi server, coba lagi." };
  }

  revalidatePath("/dashboard/organizer/apply");
  return { success: true, message: "Pengajuan terkirim. Admin akan memeriksa dalam 1–3 hari kerja." };
}
