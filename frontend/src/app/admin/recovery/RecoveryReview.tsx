"use client";

import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { reviewRecoveryAction, type RecoveryReviewState } from "./actions";

export default function RecoveryReview({ requestId }: { requestId: number }) {
  const [state, formAction, pending] = useActionState<RecoveryReviewState, FormData>(reviewRecoveryAction, {});
  const [rejecting, setRejecting] = useState(false);

  if (state.success) return <p className="text-sm text-emerald-700">{state.message}</p>;

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="requestId" value={requestId} />
      {rejecting && (
        <textarea
          name="note"
          required
          minLength={5}
          maxLength={255}
          rows={2}
          placeholder="Alasan penolakan (dikirim ke pengguna)"
          aria-label="Alasan penolakan"
          className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-sm"
        />
      )}
      {state.message && (
        <p role="alert" className="text-sm text-rose-700">
          {state.message}
        </p>
      )}
      <div className="flex gap-2">
        {rejecting ? (
          <>
            <button
              type="submit"
              name="action"
              value="REJECT"
              disabled={pending}
              className="rounded-lg bg-rose-600 text-white px-3 py-1.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Tolak"}
            </button>
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="rounded-lg border border-black/[0.12] px-3 py-1.5 text-sm cursor-pointer"
            >
              Batal
            </button>
          </>
        ) : (
          <>
            <button
              type="submit"
              name="action"
              value="APPROVE"
              disabled={pending}
              className="rounded-lg bg-[#171717] text-white px-3 py-1.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Setujui & cabut passkey lama"}
            </button>
            <button
              type="button"
              onClick={() => setRejecting(true)}
              className="rounded-lg border border-black/[0.12] px-3 py-1.5 text-sm cursor-pointer"
            >
              Tolak
            </button>
          </>
        )}
      </div>
    </form>
  );
}
