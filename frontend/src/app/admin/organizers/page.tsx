import Link from "next/link";
import { ChevronRight, Inbox } from "lucide-react";
import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import {
  backendMessage,
  formatDate,
  STATUS_BADGE,
  STATUS_LABEL,
  TYPE_LABEL,
  type OrganizerApplication,
  type OrganizerCounts,
  type OrganizerStatus,
} from "@/lib/organizer";

const STATUSES: OrganizerStatus[] = ["PENDING", "ACTIVE", "REJECTED", "SUSPENDED"];

type ListResult = { items: OrganizerApplication[]; counts: OrganizerCounts; error?: string };

async function getOrganizers(adminUserId: string, status: OrganizerStatus): Promise<ListResult> {
  const empty = { items: [], counts: { PENDING: 0, ACTIVE: 0, REJECTED: 0, SUSPENDED: 0 } };
  try {
    const res = await backendFetch(
      `/api/admin/organizers?status=${status}&adminUserId=${encodeURIComponent(adminUserId)}`,
      { cache: "no-store" },
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ...empty, error: backendMessage(data, "Gagal memuat daftar organizer.") };
    return data as ListResult;
  } catch {
    return { ...empty, error: "Gagal menghubungi server backend." };
  }
}

export default async function AdminOrganizersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const session = await getSession();
  const { status: rawStatus } = await searchParams;
  const status = STATUSES.includes(rawStatus as OrganizerStatus)
    ? (rawStatus as OrganizerStatus)
    : "PENDING";
  const { items, counts, error } = await getOrganizers(String(session?.userId), status);

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Verifikasi organizer</h1>
        <p className="text-sm text-[#736E65] mt-1">
          Periksa data legal penyelenggara sebelum mereka bisa membuat event.
        </p>
      </div>

      {/* Ringkasan per status, sekaligus jadi filter */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {STATUSES.map((s) => {
          const active = s === status;
          return (
            <Link
              key={s}
              href={`/admin/organizers?status=${s}`}
              aria-current={active ? "page" : undefined}
              className={`rounded-2xl border p-4 transition ${
                active
                  ? "border-[#FF5A36] bg-white ring-2 ring-[#FF5A36]/15"
                  : "border-black/[0.08] bg-white/60 hover:bg-white"
              }`}
            >
              <p className="text-xs font-medium text-[#736E65]">{STATUS_LABEL[s]}</p>
              <p className="text-2xl font-extrabold mt-1">{counts[s] ?? 0}</p>
            </Link>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="text-sm rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-black/[0.08] bg-white overflow-hidden">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-[#736E65]">
            <Inbox className="h-8 w-8" />
            <p className="text-sm">Tidak ada organizer berstatus {STATUS_LABEL[status].toLowerCase()}.</p>
          </div>
        ) : (
          <ul className="divide-y divide-black/[0.06]">
            {items.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/organizers/${o.id}`}
                  className="flex items-center gap-4 px-4 sm:px-5 py-4 hover:bg-[#FAF9F6] transition"
                >
                  <div className="min-w-0 flex-1 grid sm:grid-cols-[1.6fr_1fr_1fr] gap-1 sm:gap-4 sm:items-center">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{o.organizationName}</p>
                      <p className="text-xs text-[#736E65] truncate">
                        {o.applicant.name} · {o.applicant.email}
                      </p>
                    </div>
                    <p className="text-xs sm:text-sm text-[#4A463F]">{TYPE_LABEL[o.organizerType]}</p>
                    <p className="text-xs sm:text-sm text-[#736E65]">{formatDate(o.submittedAt)}</p>
                  </div>
                  <span className={`hidden sm:inline-flex text-xs font-semibold rounded-full border px-2.5 py-0.5 ${STATUS_BADGE[o.status]}`}>
                    {STATUS_LABEL[o.status]}
                  </span>
                  <span className="flex items-center gap-1 text-sm font-semibold text-[#FF5A36]">
                    <span className="hidden sm:inline">Periksa</span>
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
