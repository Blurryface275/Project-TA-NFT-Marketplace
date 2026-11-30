import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, ExternalLink, Trash2 } from "lucide-react";
import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import {
  DOC_LABEL,
  formatDate,
  formatSize,
  STATUS_BADGE,
  STATUS_LABEL,
  TYPE_LABEL,
  type OrganizerApplication,
} from "@/lib/organizer";
import ReviewPanel from "./ReviewPanel";

async function getOrganizer(id: string, adminUserId: string): Promise<OrganizerApplication | null> {
  try {
    const res = await backendFetch(
      `/api/admin/organizers/${encodeURIComponent(id)}?adminUserId=${encodeURIComponent(adminUserId)}`,
      { cache: "no-store" },
    );
    if (!res.ok) return null;
    return (await res.json()) as OrganizerApplication;
  } catch {
    return null;
  }
}

export default async function OrganizerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const session = await getSession();
  const organizer = await getOrganizer(id, String(session?.userId));
  if (!organizer) notFound();

  const documents = organizer.documents ?? [];
  const rows: [string, string][] = [
    ["Jenis", TYPE_LABEL[organizer.organizerType]],
    ...(organizer.organizerType === "BUSINESS" ? [["NIB", organizer.nib ?? "-"] as [string, string]] : []),
    ["NPWP (4 digit terakhir)", organizer.npwpLast4 ? `•••• ${organizer.npwpLast4}` : "-"],
    ["Telepon", organizer.phone],
    ["Alamat", organizer.address],
    ["Pemohon", `${organizer.applicant.name} (${organizer.applicant.email})`],
    ["Diajukan", formatDate(organizer.submittedAt)],
    ["Diputuskan", formatDate(organizer.reviewedAt)],
  ];

  return (
    <div className="max-w-6xl space-y-6">
      <Link
        href={`/admin/organizers?status=${organizer.status}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#736E65] hover:text-[#171717]"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke daftar
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight break-words min-w-0">
          {organizer.organizationName}
        </h1>
        <span className={`text-xs font-semibold rounded-full border px-2.5 py-0.5 ${STATUS_BADGE[organizer.status]}`}>
          {STATUS_LABEL[organizer.status]}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px] items-start">
        <div className="space-y-6 min-w-0">
          {/* Data pengajuan */}
          <section className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6">
            <h2 className="text-sm font-semibold mb-4">Data pengajuan</h2>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[140px_1fr] text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-[#736E65]">{label}</dt>
                  <dd className="font-medium break-words mb-2 sm:mb-0">{value}</dd>
                </div>
              ))}
            </dl>
            {organizer.status === "REJECTED" && organizer.rejectionReason && (
              <p className="mt-4 text-sm text-rose-700 bg-rose-50 rounded-lg px-3 py-2 border border-rose-100">
                <span className="font-semibold">Alasan penolakan: </span>
                {organizer.rejectionReason}
              </p>
            )}
          </section>

          {/* Dokumen */}
          <section className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-semibold">Dokumen</h2>
              <span className="inline-flex items-center gap-1 text-xs text-[#736E65]">
                <Trash2 className="h-3.5 w-3.5" />
                Dihapus otomatis setelah keputusan
              </span>
            </div>
            {documents.length === 0 ? (
              <p className="text-sm text-[#736E65]">
                {organizer.status === "PENDING"
                  ? "Tidak ada dokumen terlampir."
                  : "Dokumen sudah dihapus karena pengajuan sudah diputuskan."}
              </p>
            ) : (
              <ul className="space-y-2">
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <a
                      href={`/admin/organizers/${organizer.id}/documents/${doc.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-xl border border-black/[0.08] px-4 py-3 hover:bg-[#FAF9F6] transition"
                    >
                      <FileText className="h-5 w-5 text-[#FF5A36] shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{DOC_LABEL[doc.docType]}</span>
                        <span className="block text-xs text-[#736E65] truncate">
                          {doc.originalName} · {formatSize(doc.size)}
                        </span>
                      </span>
                      <ExternalLink className="h-4 w-4 text-[#736E65] shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <ReviewPanel organizerId={organizer.id} status={organizer.status} organizerType={organizer.organizerType} />
      </div>
    </div>
  );
}
