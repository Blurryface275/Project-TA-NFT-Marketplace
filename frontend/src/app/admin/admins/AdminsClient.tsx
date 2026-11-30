"use client";

import { useActionState } from "react";
import { UserPlus } from "lucide-react";
import { PasswordInput } from "@/components/ui/PasswordInput";
import {
  createAdminAction,
  setAdminActiveAction,
  type AdminAccountState,
} from "./actions";

const inputClass =
  "w-full bg-white border border-black/[0.1] rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-[#FF5A36] focus:ring-1 focus:ring-[#FF5A36] min-h-[44px]";

function Feedback({ state }: { state: AdminAccountState }) {
  if (!state.message) return null;
  return (
    <p
      role={state.success ? "status" : "alert"}
      className={`text-sm rounded-lg px-3 py-2 border ${
        state.success
          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
          : "bg-rose-50 border-rose-200 text-rose-700"
      }`}
    >
      {state.message}
    </p>
  );
}

export function CreateAdminForm() {
  const [state, formAction, pending] = useActionState(createAdminAction, {});

  return (
    <form action={formAction} className="rounded-2xl border border-black/[0.08] bg-white p-5 space-y-4">
      <div className="flex items-center gap-2">
        <UserPlus className="h-5 w-5 text-[#FF5A36]" aria-hidden="true" />
        <h2 className="font-bold">Tambah administrator</h2>
      </div>
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="admin-name" className="text-xs font-medium text-[#4A463F]">
            Nama
          </label>
          <input id="admin-name" name="name" required autoComplete="off" className={inputClass} />
        </div>
        <div className="space-y-1">
          <label htmlFor="admin-email" className="text-xs font-medium text-[#4A463F]">
            Email
          </label>
          <input
            id="admin-email"
            name="email"
            type="email"
            required
            autoComplete="off"
            spellCheck={false}
            className={inputClass}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="admin-password" className="text-xs font-medium text-[#4A463F]">
          Password awal
        </label>
        <PasswordInput id="admin-password" name="password" autoComplete="new-password" />
        <p className="text-[11px] text-[#736E65]">
          15–64 karakter, memuat angka dan simbol, tidak memuat nama atau email.
        </p>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#FF5A36] hover:bg-[#F04824] text-white text-sm font-bold disabled:opacity-50 cursor-pointer min-h-[44px]"
      >
        {pending ? "Menyimpan..." : "Tambah admin"}
      </button>
    </form>
  );
}

export function ToggleAdminButton({ adminId, isActive }: { adminId: number; isActive: boolean }) {
  const [state, formAction, pending] = useActionState(setAdminActiveAction, {});

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (isActive && !confirm("Nonaktifkan admin ini? Dia tidak bisa masuk sampai diaktifkan lagi.")) {
          e.preventDefault();
        }
      }}
      className="flex flex-col items-end gap-1"
    >
      <input type="hidden" name="adminId" value={adminId} />
      <input type="hidden" name="active" value={String(!isActive)} />
      <button
        type="submit"
        disabled={pending}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer disabled:opacity-50 min-h-[36px] ${
          isActive
            ? "border-rose-200 text-rose-700 hover:bg-rose-50"
            : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
        }`}
      >
        {pending ? "..." : isActive ? "Nonaktifkan" : "Aktifkan"}
      </button>
      {state.message && !state.success && (
        <span role="alert" className="text-[11px] text-rose-600">
          {state.message}
        </span>
      )}
    </form>
  );
}
