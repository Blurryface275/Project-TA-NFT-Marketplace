import Link from "next/link";
import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import { backendMessage, formatDate } from "@/lib/organizer";
import RecoveryReview from "./RecoveryReview";

type RecoveryRow = {
  id: number;
  status: "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED";
  reason: string;
  nikMatched: boolean;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  name: string;
  email: string;
  kycName: string | null;
  walletAddress: string | null;
};

const TABS = [
  { status: "PENDING", label: "Menunggu" },
  { status: "APPROVED", label: "Disetujui" },
  { status: "COMPLETED", label: "Selesai" },
  { status: "REJECTED", label: "Ditolak" },
] as const;

async function getRequests(adminUserId: string, status: string) {
  try {
    const res = await backendFetch(
      `/api/admin/account-recovery?adminUserId=${encodeURIComponent(adminUserId)}&status=${status}`,
      { cache: "no-store" },
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) return { items: [] as RecoveryRow[], error: backendMessage(data, "Gagal memuat permintaan.") };
    return { items: data as RecoveryRow[] };
  } catch {
    return { items: [] as RecoveryRow[], error: "Gagal menghubungi server backend." };
  }
}

export default async function AdminRecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  // Layout /admin sudah memastikan role ADMIN
  const session = await getSession();
  const { status: rawStatus } = await searchParams;
  const status = TABS.some((t) => t.status === rawStatus) ? rawStatus! : "PENDING";
  const { items, error } = await getRequests(String(session?.userId ?? ""), status);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Pemulihan akun</h1>
        <p className="text-sm text-[#736E65]">
          Pengguna yang kehilangan passkey. NIK yang mereka ketik sudah dicocokkan otomatis dengan
          hash NIK di data KYC. Hubungi pengguna lewat email akunnya bila ragu sebelum menyetujui.
        </p>
      </div>

      <nav aria-label="Filter status" className="flex gap-1 flex-wrap">
        {TABS.map((t) => (
          <Link
            key={t.status}
            href={`/admin/recovery?status=${t.status}`}
            aria-current={t.status === status ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              t.status === status ? "bg-[#FFF5F2] text-[#FF5A36]" : "text-[#736E65] hover:bg-stone-200/50"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {error && (
        <p role="alert" className="text-sm rounded-lg px-3 py-2 border bg-rose-50 border-rose-200 text-rose-700">
          {error}
        </p>
      )}

      {items.length === 0 && !error ? (
        <p className="text-sm text-[#736E65]">Tidak ada permintaan.</p>
      ) : (
        <ul className="divide-y divide-black/[0.06] rounded-2xl border border-black/[0.08] bg-white">
          {items.map((r) => (
            <li key={r.id} className="p-4 space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-sm text-[#736E65] break-all">{r.email}</p>
                  {r.kycName && <p className="text-xs text-[#736E65]">Nama KYC: {r.kycName}</p>}
                  <p className="text-xs text-[#736E65] break-all">Dompet: {r.walletAddress ?? "-"}</p>
                </div>
                <div className="text-right space-y-1">
                  <span
                    className={`inline-block text-xs font-bold rounded-full px-2.5 py-1 border ${
                      r.nikMatched
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-rose-50 text-rose-700 border-rose-200"
                    }`}
                  >
                    {r.nikMatched ? "NIK cocok" : "NIK tidak cocok"}
                  </span>
                  <p className="text-xs text-[#736E65]">Diajukan {formatDate(r.createdAt)}</p>
                </div>
              </div>
              <p className="text-sm whitespace-pre-line">{r.reason}</p>
              {r.reviewNote && <p className="text-sm text-[#736E65]">Catatan: {r.reviewNote}</p>}
              {r.status === "PENDING" && <RecoveryReview requestId={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
