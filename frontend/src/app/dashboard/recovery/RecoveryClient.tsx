"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, Loader2 } from "lucide-react";
import { registerPasskey } from "@/lib/passkey";
import {
  createRecoveryAction,
  registerRecoveryPasskeyAction,
  type RecoveryFormState,
  type RecoveryInfo,
} from "./actions";

const STATUS_TEXT = {
  PENDING: "Menunggu pemeriksaan admin. Kamu akan dapat notifikasi setelah diputuskan.",
  APPROVED: "Disetujui. Passkey lama sudah dicabut, daftarkan passkey baru di perangkat ini.",
  REJECTED: "Ditolak.",
  COMPLETED: "Selesai. Passkey baru sudah aktif.",
} as const;

export default function RecoveryClient({ info, email }: { info: RecoveryInfo; email: string }) {
  const request = info.request;
  const canRequest =
    info.walletActive && (!request || request.status === "REJECTED" || request.status === "COMPLETED");

  return (
    <div className="space-y-6">
      {request && (
        <section className="rounded-2xl border border-black/[0.08] bg-white p-5 space-y-2" aria-live="polite">
          <h2 className="font-bold">Permintaan terakhir</h2>
          <p className="text-sm">{STATUS_TEXT[request.status]}</p>
          {request.reviewNote && (
            <p className="text-sm text-[#736E65]">Catatan admin: {request.reviewNote}</p>
          )}
          {request.status === "APPROVED" && <NewPasskeyButton email={email} />}
        </section>
      )}

      {!info.walletActive && (
        <p className="text-sm rounded-xl border border-black/[0.08] bg-white p-4 text-[#736E65]">
          Dompet tiket kamu belum aktif, jadi belum ada passkey yang perlu dipulihkan.
        </p>
      )}

      {canRequest && <RequestForm />}
    </div>
  );
}

function RequestForm() {
  const [state, formAction, pending] = useActionState<RecoveryFormState, FormData>(createRecoveryAction, {});

  return (
    <form action={formAction} className="rounded-2xl border border-black/[0.08] bg-white p-5 space-y-4">
      <h2 className="font-bold">Hubungi admin</h2>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">NIK sesuai KTP</span>
        <input
          name="nik"
          inputMode="numeric"
          pattern="\d{16}"
          maxLength={16}
          required
          autoComplete="off"
          className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-sm"
        />
        <span className="block text-xs text-[#736E65]">
          Dicocokkan dengan hash NIK saat daftar. NIK tidak disimpan.
        </span>
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Apa yang terjadi?</span>
        <textarea
          name="reason"
          required
          minLength={10}
          maxLength={500}
          rows={4}
          placeholder="Contoh: HP saya hilang, passkey ada di HP itu."
          className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-sm"
        />
      </label>
      {state.message && (
        <p
          role="alert"
          className={`text-sm rounded-lg px-3 py-2 border ${
            state.success
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-lg bg-[#171717] text-white px-4 py-2 text-sm font-semibold disabled:opacity-60 cursor-pointer"
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        Kirim ke admin
      </button>
    </form>
  );
}

function NewPasskeyButton({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    setBusy(true);
    setError(null);
    try {
      // Alamat dompet dari passkey baru diabaikan: dompet lama tetap dipakai
      const passkey = await registerPasskey(email);
      const res = await registerRecoveryPasskeyAction({
        pubX: passkey.pubX,
        pubY: passkey.pubY,
        credentialId: passkey.credentialId,
      });
      if (!res.success) {
        setError(res.message || "Gagal mendaftarkan passkey baru.");
        return;
      }
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Pendaftaran passkey dibatalkan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 pt-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-lg bg-[#FF5A36] text-white px-4 py-2 text-sm font-semibold disabled:opacity-60 cursor-pointer"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
        Daftarkan passkey baru
      </button>
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
