"use client";

import { startTransition, useActionState, useState } from "react";
import { Building2, User, Upload, Loader2, ShieldCheck, CheckCircle2 } from "lucide-react";
import type { OrganizerType } from "@/lib/organizer";
import { applyOrganizerAction, type ApplyState } from "./actions";

const inputClass =
  "w-full rounded-xl border border-black/[0.1] bg-white px-3.5 py-2.5 text-sm text-[#171717] placeholder:text-[#A8A29A] focus:outline-none focus:ring-2 focus:ring-[#FF5A36]/30 focus:border-[#FF5A36] transition";

export default function ApplyForm() {
  const [state, formAction, pending] = useActionState<ApplyState, FormData>(
    applyOrganizerAction,
    {},
  );
  const [type, setType] = useState<OrganizerType>("BUSINESS");
  const errors = state.errors ?? {};

  if (state.success) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 flex gap-3">
        <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0" />
        <p className="text-sm text-[#171717]">{state.message}</p>
      </div>
    );
  }

  return (
    <form
      // Submit manual: aksi lewat prop `action` mereset form, isian & file hilang saat validasi gagal
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="rounded-3xl border border-black/[0.08] bg-white p-5 sm:p-8 space-y-7 shadow-[0_4px_30px_rgba(0,0,0,0.03)]"
    >
      {state.message && (
        <p role="alert" className="text-sm rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3">
          {state.message}
        </p>
      )}

      {/* Jenis organizer */}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#171717] mb-3">Jenis organizer</legend>
        <input type="hidden" name="organizerType" value={type} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <TypeOption
            active={type === "BUSINESS"}
            onClick={() => setType("BUSINESS")}
            icon={<Building2 className="h-5 w-5" />}
            title="Badan usaha"
            desc="PT, CV, yayasan, atau EO berbadan hukum"
          />
          <TypeOption
            active={type === "INDIVIDUAL"}
            onClick={() => setType("INDIVIDUAL")}
            icon={<User className="h-5 w-5" />}
            title="Perorangan"
            desc="Komunitas atau penyelenggara pribadi"
          />
        </div>
      </fieldset>

      {/* Data penyelenggara */}
      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-[#171717]">Data penyelenggara</h2>
        <Field label={type === "BUSINESS" ? "Nama badan usaha" : "Nama penyelenggara"} error={errors.organizationName}>
          <input name="organizationName" required minLength={3} maxLength={100} className={inputClass} placeholder="cth. PT Suara Nusantara" />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {type === "BUSINESS" && (
            <Field label="NIB (13 digit)" error={errors.nib}>
              <input name="nib" inputMode="numeric" pattern="\d{13}" maxLength={13} required className={inputClass} placeholder="1234567890123" />
            </Field>
          )}
          <Field label="NPWP (15–16 digit)" error={errors.npwp}>
            <input name="npwp" inputMode="numeric" pattern="\d{15,16}" maxLength={16} required className={inputClass} placeholder="Tanpa titik dan strip" />
          </Field>
          <Field label="Nomor telepon" error={errors.phone}>
            <input name="phone" type="tel" required className={inputClass} placeholder="08xxxxxxxxxx" />
          </Field>
        </div>
        <Field label="Alamat" error={errors.address}>
          <textarea name="address" required rows={3} maxLength={300} className={inputClass} placeholder="Alamat kantor atau domisili" />
        </Field>
      </section>

      {/* Dokumen */}
      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#171717]">Dokumen pendukung</h2>
          <p className="text-xs text-[#736E65] mt-1">PDF, JPG, atau PNG. Maksimal 5 MB per file.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {type === "BUSINESS" && (
            <FileField name="aktaFile" label="Akta pendirian / NIB" error={errors.aktaFile} />
          )}
          <FileField name="npwpFile" label="Kartu NPWP" error={errors.npwpFile} />
          <FileField name="ktpFile" label="KTP penanggung jawab" error={errors.ktpFile} />
        </div>
        <div className="flex gap-2.5 rounded-xl bg-[#F7F5EE] px-4 py-3 text-xs text-[#4A463F]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#FF5A36] mt-0.5" />
          <span>
            Dokumen disimpan sementara di server (tidak publik) dan dihapus otomatis setelah admin
            memutuskan. Yang disimpan permanen hanya nomor NIB/NPWP dan hasil keputusan.
          </span>
        </div>
      </section>

      <button
        type="submit"
        disabled={pending}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF5A36] hover:bg-[#E54823] disabled:opacity-60 px-6 py-3 text-sm font-semibold text-white transition cursor-pointer"
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        {pending ? "Mengirim..." : "Kirim pengajuan"}
      </button>
    </form>
  );
}

function TypeOption(props: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-pressed={props.active}
      className={`flex gap-3 text-left rounded-2xl border p-4 transition cursor-pointer ${
        props.active
          ? "border-[#FF5A36] bg-[#FFF5F2] ring-2 ring-[#FF5A36]/20"
          : "border-black/[0.1] hover:border-black/20"
      }`}
    >
      <span className={props.active ? "text-[#FF5A36]" : "text-[#736E65]"}>{props.icon}</span>
      <span>
        <span className="block text-sm font-semibold text-[#171717]">{props.title}</span>
        <span className="block text-xs text-[#736E65] mt-0.5">{props.desc}</span>
      </span>
    </button>
  );
}

function Field(props: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-[#4A463F]">{props.label}</span>
      {props.children}
      {props.error && <span className="block text-xs text-rose-600">{props.error}</span>}
    </label>
  );
}

function FileField(props: { name: string; label: string; error?: string }) {
  const [fileName, setFileName] = useState<string | null>(null);
  return (
    <label
      className={`flex flex-col gap-2 rounded-2xl border border-dashed p-4 cursor-pointer transition hover:bg-[#FAF9F6] ${
        props.error ? "border-rose-300" : "border-black/[0.15]"
      }`}
    >
      <span className="flex items-center gap-2 text-sm font-medium text-[#171717]">
        <Upload className="h-4 w-4 text-[#736E65]" />
        {props.label}
      </span>
      <span className="text-xs text-[#736E65] truncate">{fileName ?? "Pilih file..."}</span>
      <input
        type="file"
        name={props.name}
        accept="application/pdf,image/jpeg,image/png"
        required
        className="sr-only"
        onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
      />
      {props.error && <span className="text-xs text-rose-600">{props.error}</span>}
    </label>
  );
}
