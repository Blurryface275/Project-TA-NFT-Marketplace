// Tipe dan label bersama untuk fitur verifikasi organizer.
// Bentuk data ini adalah kontrak yang harus dikembalikan backend.

export type OrganizerStatus = "PENDING" | "ACTIVE" | "REJECTED" | "SUSPENDED";
export type OrganizerType = "INDIVIDUAL" | "BUSINESS";
export type OrganizerDocType = "AKTA" | "NPWP" | "KTP";

export type OrganizerDocument = {
  id: number;
  docType: OrganizerDocType;
  originalName: string;
  mimeType: string;
  size: number;
};

export type OrganizerApplication = {
  id: number;
  organizationName: string;
  organizerType: OrganizerType;
  status: OrganizerStatus;
  nib: string | null;
  npwpLast4: string | null;
  address: string;
  phone: string;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  applicant: { id: number; name: string; email: string };
  documents?: OrganizerDocument[];
};

export type OrganizerCounts = Record<OrganizerStatus, number>;

export const STATUS_LABEL: Record<OrganizerStatus, string> = {
  PENDING: "Menunggu",
  ACTIVE: "Aktif",
  REJECTED: "Ditolak",
  SUSPENDED: "Ditangguhkan",
};

export const STATUS_BADGE: Record<OrganizerStatus, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  SUSPENDED: "bg-stone-100 text-stone-600 border-stone-200",
};

export const TYPE_LABEL: Record<OrganizerType, string> = {
  INDIVIDUAL: "Perorangan",
  BUSINESS: "Badan usaha",
};

export const DOC_LABEL: Record<OrganizerDocType, string> = {
  AKTA: "Akta pendirian / NIB",
  NPWP: "Kartu NPWP",
  KTP: "KTP penanggung jawab",
};

export function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function backendMessage(data: unknown, fallback: string): string {
  const msg = (data as { message?: unknown })?.message;
  if (Array.isArray(msg)) return msg.join(", ");
  return typeof msg === "string" && msg ? msg : fallback;
}
