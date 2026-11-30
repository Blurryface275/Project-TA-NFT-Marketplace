"use client";

import { useActionState, useState } from "react";
import { Check, X, Loader2, PauseCircle, PlayCircle } from "lucide-react";
import type { OrganizerStatus, OrganizerType } from "@/lib/organizer";
import {
  reviewOrganizerAction,
  setOrganizerActiveAction,
  type AdminActionState,
} from "../actions";

const CHECKLIST: Record<OrganizerType, string[]> = {
  BUSINESS: [
    "Nama di akta / NIB sama dengan nama badan usaha",
    "NIB 13 digit cocok dengan dokumen",
    "4 digit terakhir NPWP di kartu sama dengan isian",
    "Nama di KTP penanggung jawab terbaca jelas",
  ],
  INDIVIDUAL: [
    "Nama di KTP sama dengan nama akun pemohon",
    "4 digit terakhir NPWP di kartu sama dengan isian",
    "Foto dokumen jelas, tidak terpotong atau diedit",
  ],
};

export default function ReviewPanel(props: {
  organizerId: number;
  status: OrganizerStatus;
  organizerType: OrganizerType;
}) {
  if (props.status === "PENDING") return <PendingReview {...props} />;
  if (props.status === "ACTIVE" || props.status === "SUSPENDED") return <ActiveToggle {...props} />;
  return (
    <aside className="rounded-2xl border border-black/[0.08] bg-white p-5 text-sm text-[#736E65]">
      Pengajuan ini sudah ditolak. Pemohon bisa memperbaiki data lalu mengajukan ulang.
    </aside>
  );
}

function PendingReview({ organizerId, organizerType }: { organizerId: number; organizerType: OrganizerType }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(reviewOrganizerAction, {});
  const items = CHECKLIST[organizerType];
  const [checked, setChecked] = useState<boolean[]>(() => items.map(() => false));
  const [rejecting, setRejecting] = useState(false);
  const allChecked = checked.every(Boolean);

  if (state.success) return <Result message={state.message} />;

  return (
    <aside className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6 space-y-5 lg:sticky lg:top-6">
      <div>
        <h2 className="text-sm font-semibold">Daftar periksa</h2>
        <p className="text-xs text-[#736E65] mt-1">Centang semua sebelum menyetujui.</p>
      </div>

      <ul className="space-y-2.5">
        {items.map((item, i) => (
          <li key={item}>
            <label className="flex gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={checked[i]}
                onChange={(e) => setChecked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                className="mt-0.5 h-4 w-4 accent-[#FF5A36] shrink-0"
              />
              <span>{item}</span>
            </label>
          </li>
        ))}
      </ul>

      {state.message && (
        <p role="alert" className="text-sm rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2">
          {state.message}
        </p>
      )}

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="organizerId" value={organizerId} />

        {rejecting ? (
          <>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#4A463F]">Alasan penolakan (dikirim ke pemohon)</span>
              <textarea
                name="reason"
                required
                minLength={10}
                maxLength={500}
                rows={4}
                autoFocus
                placeholder="cth. Nama di akta tidak sama dengan nama badan usaha."
                className="w-full rounded-xl border border-black/[0.1] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-300"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRejecting(false)}
                className="flex-1 rounded-xl border border-black/[0.1] px-4 py-2.5 text-sm font-semibold hover:bg-stone-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                name="decision"
                value="REJECT"
                disabled={pending}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                Tolak
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              name="decision"
              value="APPROVE"
              disabled={pending || !allChecked}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF5A36] hover:bg-[#E54823] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Setujui
            </button>
            <button
              type="button"
              onClick={() => setRejecting(true)}
              className="rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 px-4 py-2.5 text-sm font-semibold cursor-pointer"
            >
              Tolak pengajuan
            </button>
          </div>
        )}
      </form>
    </aside>
  );
}

function ActiveToggle({ organizerId, status }: { organizerId: number; status: OrganizerStatus }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(setOrganizerActiveAction, {});
  const suspend = status === "ACTIVE";

  return (
    <aside className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6 space-y-4">
      <p className="text-sm text-[#4A463F]">
        {suspend
          ? "Organizer aktif. Menangguhkan akun membuatnya tidak bisa membuat event baru."
          : "Organizer sedang ditangguhkan. Aktifkan lagi supaya bisa membuat event."}
      </p>
      {state.message && (
        <p
          role="status"
          className={`text-sm rounded-xl px-3 py-2 border ${
            state.success ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {state.message}
        </p>
      )}
      <form
        action={formAction}
        onSubmit={(e) => {
          if (suspend && !confirm("Tangguhkan organizer ini?")) e.preventDefault();
        }}
      >
        <input type="hidden" name="organizerId" value={organizerId} />
        <input type="hidden" name="action" value={suspend ? "suspend" : "reactivate"} />
        <button
          type="submit"
          disabled={pending}
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer ${
            suspend ? "border border-black/[0.1] hover:bg-stone-50" : "bg-[#FF5A36] hover:bg-[#E54823] text-white"
          }`}
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : suspend ? (
            <PauseCircle className="h-4 w-4" />
          ) : (
            <PlayCircle className="h-4 w-4" />
          )}
          {suspend ? "Tangguhkan" : "Aktifkan kembali"}
        </button>
      </form>
    </aside>
  );
}

function Result({ message }: { message?: string }) {
  return (
    <aside className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-800 flex gap-2">
      <Check className="h-5 w-5 shrink-0" />
      {message}
    </aside>
  );
}
