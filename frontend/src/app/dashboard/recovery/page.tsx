import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getRecoveryInfo } from "./actions";
import RecoveryClient from "./RecoveryClient";

export default async function RecoveryPage() {
  const session = await getSession();
  if (!session?.userId) redirect("/login");

  const { info, error } = await getRecoveryInfo();

  return (
    <div className="container max-w-2xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      <div className="border-b border-slate-200/80 pb-6 space-y-1">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Kehilangan passkey</h1>
        <p className="text-sm text-slate-500 font-medium">
          HP hilang atau ganti perangkat? Minta admin mencabut passkey lama. Setelah disetujui, kamu
          mendaftarkan passkey baru dan tiket tetap di dompet yang sama.
        </p>
      </div>
      {error || !info ? (
        <p role="alert" className="text-sm rounded-lg px-3 py-2 border bg-rose-50 border-rose-200 text-rose-700">
          {error}
        </p>
      ) : (
        <RecoveryClient info={info} email={String(session.email ?? "")} />
      )}
    </div>
  );
}
