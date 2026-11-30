import { redirect } from "next/navigation";
import { Clock, CheckCircle2, XCircle, PauseCircle } from "lucide-react";
import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import { logout } from "@/app/login/actions";
import {
  formatDate,
  STATUS_LABEL,
  TYPE_LABEL,
  type OrganizerApplication,
} from "@/lib/organizer";
import ApplyForm from "./ApplyForm";

type MyApplication = Pick<
  OrganizerApplication,
  "status" | "organizationName" | "organizerType" | "rejectionReason" | "submittedAt"
>;

async function getMyApplication(userId: string): Promise<MyApplication | null> {
  try {
    const res = await backendFetch(`/api/organizers/me?userId=${encodeURIComponent(userId)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.status ? (data as MyApplication) : null;
  } catch {
    return null;
  }
}

export default async function OrganizerApplyPage() {
  const session = await getSession();
  if (!session?.userId) redirect("/login");
  // Hanya akun penyelenggara yang belum disetujui (akun pembeli tidak bisa jadi organizer)
  if (session.role !== "ORGANIZER_PENDING") redirect("/dashboard");

  const application = await getMyApplication(String(session.userId));
  const canSubmit = !application || application.status === "REJECTED";

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#171717]">
          Pengajuan penyelenggara
        </h1>
        <p className="text-sm sm:text-base text-[#736E65] max-w-xl">
          Lengkapi data organisasi, NPWP, dan dokumen legal. Admin memeriksa data legal dalam 1–3 hari
          kerja. Dokumen hanya dipakai untuk verifikasi dan dihapus setelah ada keputusan.
        </p>
      </div>

      {application && <StatusCard application={application} />}

      {canSubmit && <ApplyForm />}
    </div>
  );
}

function StatusCard({ application }: { application: MyApplication }) {
  const config = {
    PENDING: {
      icon: Clock,
      box: "border-amber-200 bg-amber-50",
      iconColor: "text-amber-600",
      text: "Pengajuanmu sedang diperiksa admin. Kami kirim email begitu ada keputusan.",
    },
    ACTIVE: {
      icon: CheckCircle2,
      box: "border-emerald-200 bg-emerald-50",
      iconColor: "text-emerald-600",
      text: "Pengajuan disetujui. Keluar lalu masuk lagi untuk membuka menu organizer.",
    },
    REJECTED: {
      icon: XCircle,
      box: "border-rose-200 bg-rose-50",
      iconColor: "text-rose-600",
      text: "Pengajuan ditolak. Perbaiki data sesuai alasan di bawah, lalu ajukan ulang.",
    },
    SUSPENDED: {
      icon: PauseCircle,
      box: "border-stone-200 bg-stone-100",
      iconColor: "text-stone-600",
      text: "Akun organizermu sedang ditangguhkan. Hubungi admin untuk informasi lebih lanjut.",
    },
  }[application.status];
  const Icon = config.icon;

  return (
    <div className={`rounded-2xl border p-5 flex gap-4 ${config.box}`}>
      <Icon className={`h-6 w-6 shrink-0 ${config.iconColor}`} />
      <div className="space-y-1.5 min-w-0">
        <p className="font-semibold text-[#171717]">
          {application.organizationName} · {TYPE_LABEL[application.organizerType]} ·{" "}
          {STATUS_LABEL[application.status]}
        </p>
        <p className="text-sm text-[#4A463F]">{config.text}</p>
        {application.status === "REJECTED" && application.rejectionReason && (
          <p className="text-sm text-rose-700 bg-white/70 rounded-lg px-3 py-2 border border-rose-100">
            <span className="font-semibold">Alasan: </span>
            {application.rejectionReason}
          </p>
        )}
        <p className="text-xs text-[#736E65]">Diajukan {formatDate(application.submittedAt)}</p>
        {application.status === "ACTIVE" && (
          <form action={logout}>
            <button
              type="submit"
              className="text-sm font-semibold text-[#FF5A36] hover:underline cursor-pointer"
            >
              Keluar dan masuk ulang
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
