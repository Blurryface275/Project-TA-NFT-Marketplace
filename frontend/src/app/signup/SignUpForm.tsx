"use client";

import { useState, useActionState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signup, verifyOtpAction, resendOtpAction } from "./actions";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PasswordChecklist } from "./PasswordChecklist";
import { ArrowRight, RefreshCw, ArrowLeft } from "lucide-react";

export function SignUpForm() {
  const router = useRouter();
  const [signupState, signupAction, signupPending] = useActionState(signup, undefined);

  const [otp, setOtp] = useState("");
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccess, setOtpSuccess] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [stepOverride, setStepOverride] = useState<"form" | null>(null);
  // Nilai nama, email, password dibaca untuk checklist password real-time
  const emptyFields = { name: "", email: "", password: "" };
  const [fields, setFields] = useState(emptyFields);
  const [accountType, setAccountType] = useState<"CUSTOMER" | "ORGANIZER">("CUSTOMER");

  const registeredEmail = signupState?.email || "";
  const isOtpStep = signupState?.step === "verify_otp" && stepOverride !== "form";

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setOtpError("Masukkan 6 digit kode verifikasi.");
      return;
    }
    setIsVerifyingOtp(true);
    setOtpError(null);
    const res = await verifyOtpAction(registeredEmail, otp);
    setIsVerifyingOtp(false);

    if (!res.success) {
      setOtpError(res.message);
      return;
    }

    setOtpSuccess("Email terverifikasi. Mengalihkan ke login...");
    setTimeout(() => {
      router.push(`/login?verified=true&email=${encodeURIComponent(registeredEmail)}`);
    }, 1200);
  };

  const handleResendOtp = async () => {
    setIsResending(true);
    setResendNotice(null);
    setOtpError(null);
    const res = await resendOtpAction(registeredEmail);
    setIsResending(false);
    setResendNotice(res.message);
  };

  return (
    <div className="w-full max-w-[400px] bg-white rounded-3xl p-6 sm:p-8 shadow-[0_4px_30px_rgba(0,0,0,0.03)] border border-slate-100/60 transition-all">
      {/* Title & Subtitle */}
      <div className="mb-6">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          {isOtpStep ? "Verifikasi Email" : "Daftar Akun"}
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          {isOtpStep
            ? `Kode dikirim ke ${registeredEmail}`
            : "Buat akun baru untuk mulai memesan tiket"}
        </p>
      </div>

      {/* Segmented Pill Navigation */}
      {!isOtpStep && (
        <div
          role="tablist"
          aria-label="Pilihan Autentikasi"
          className="flex bg-slate-100/70 p-1 rounded-2xl mb-6"
        >
          <Link
            href="/login"
            role="tab"
            aria-selected={false}
            className="flex-1 py-2 text-xs font-semibold rounded-xl text-slate-500 hover:text-slate-800 text-center min-h-[38px] flex items-center justify-center transition-all duration-200"
          >
            Masuk
          </Link>
          <span
            role="tab"
            aria-selected={true}
            className="flex-1 py-2 text-xs font-semibold rounded-xl bg-white text-slate-900 shadow-sm text-center min-h-[38px] flex items-center justify-center"
          >
            Daftar
          </span>
        </div>
      )}

      {/* OTP Verification Step */}
      {isOtpStep ? (
        <div className="space-y-4">
          {otpSuccess && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-2xl bg-emerald-50 border border-emerald-100 text-xs text-emerald-800 text-center font-medium"
            >
              {otpSuccess}
            </div>
          )}

          {otpError && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3 rounded-2xl bg-rose-50 border border-rose-100 text-xs text-rose-600 text-center font-medium"
            >
              {otpError}
            </div>
          )}

          {resendNotice && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-2xl bg-slate-50 border border-slate-100 text-xs text-slate-600 text-center"
            >
              {resendNotice}
            </div>
          )}

          <form onSubmit={handleOtpSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="otp"
                className="text-xs font-medium text-slate-600 block text-center"
              >
                Kode 6 Digit
              </label>
              <input
                type="text"
                id="otp"
                name="otp"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="••••••"
                autoFocus
                aria-required="true"
                aria-invalid={!!otpError}
                className="w-full bg-slate-50/70 border border-slate-200/50 rounded-2xl px-4 py-3 text-center text-2xl tracking-[0.35em] font-semibold text-slate-900 outline-none focus:bg-white focus:border-[#FF5A36] focus:ring-1 focus:ring-[#FF5A36] transition-all min-h-[52px]"
              />
            </div>

            <button
              type="submit"
              disabled={isVerifyingOtp || otp.length !== 6 || !!otpSuccess}
              className="w-full py-3 px-4 bg-[#FF5A36] hover:bg-[#F04824] active:bg-[#E03C18] text-white text-xs font-bold rounded-2xl shadow-sm shadow-[#FF5A36]/20 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 cursor-pointer border-0 min-h-[46px]"
            >
              {isVerifyingOtp ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Memverifikasi...</span>
                  <span className="sr-only">Sedang memverifikasi kode</span>
                </>
              ) : (
                <span>Verifikasi Akun</span>
              )}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100/80 flex items-center justify-between text-xs text-slate-500">
            <button
              type="button"
              onClick={handleResendOtp}
              disabled={isResending || !!otpSuccess}
              className="hover:text-[#FF5A36] font-medium transition flex items-center gap-1 cursor-pointer disabled:opacity-40 min-h-[36px]"
            >
              <RefreshCw
                className={`w-3 h-3 ${isResending ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Kirim Ulang</span>
            </button>
            <button
              type="button"
              onClick={() => setStepOverride("form")}
              className="hover:text-slate-800 transition flex items-center gap-1 cursor-pointer min-h-[36px]"
            >
              <ArrowLeft className="w-3 h-3" aria-hidden="true" />
              <span>Ganti Email</span>
            </button>
          </div>
        </div>
      ) : (
        /* Signup Form Step */
        <form
          action={signupAction}
          className="space-y-3.5"
          noValidate
          onChange={(e) => {
            const { name, value } = e.nativeEvent.target as HTMLInputElement;
            if (name in emptyFields) setFields((f) => ({ ...f, [name]: value }));
          }}
          // React mengosongkan form setelah action selesai, jadi checklist ikut dikosongkan
          onReset={() => setFields(emptyFields)}
        >
          {signupState?.message && (
            <div
              role="alert"
              aria-live="assertive"
              className="p-3 rounded-2xl bg-rose-50 border border-rose-100 text-xs text-rose-600 font-medium"
            >
              {signupState.message}
            </div>
          )}

          {/* Akun pembeli dan penyelenggara dipisah sejak pendaftaran */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium text-slate-700 mb-1.5">Daftar sebagai</legend>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: "CUSTOMER", label: "Pembeli tiket", hint: "Beli & jual kembali tiket" },
                { value: "ORGANIZER", label: "Penyelenggara", hint: "Buat & kelola event" },
              ].map((opt) => (
                <label
                  key={opt.value}
                  className={`flex flex-col gap-0.5 rounded-2xl border px-3 py-2.5 cursor-pointer transition min-h-[44px] has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-[#FF5A36] ${
                    accountType === opt.value
                      ? "border-[#FF5A36] bg-[#FFF5F2]"
                      : "border-slate-200/70 bg-slate-50/70 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="accountType"
                    value={opt.value}
                    checked={accountType === opt.value}
                    onChange={() => setAccountType(opt.value as "CUSTOMER" | "ORGANIZER")}
                    className="sr-only"
                  />
                  <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                  <span className="text-[10px] text-slate-500">{opt.hint}</span>
                </label>
              ))}
            </div>
            {accountType === "ORGANIZER" && (
              <p className="text-[10px] text-slate-500">
                Akun penyelenggara tidak memakai NIK. Setelah verifikasi email dan masuk, kamu
                diminta mengisi data organisasi, NPWP, dan dokumen legal untuk diperiksa admin.
              </p>
            )}
          </fieldset>

          <div className="space-y-1">
            <label htmlFor="signup-name" className="text-xs font-medium text-slate-700 block">
              Nama Lengkap
            </label>
            <input
              id="signup-name"
              name="name"
              type="text"
              required
              autoComplete="name"
              aria-required="true"
              aria-invalid={!!signupState?.errors?.name}
              aria-describedby={signupState?.errors?.name ? "signup-name-error" : undefined}
              placeholder="Nama lengkap sesuai identitas"
              className="w-full bg-slate-50/70 border border-slate-200/50 rounded-2xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#FF5A36] focus:ring-1 focus:ring-[#FF5A36] transition-all duration-150 min-h-[44px]"
            />
            {signupState?.errors?.name && (
              <p id="signup-name-error" role="alert" className="text-[11px] text-rose-500 mt-1">
                {signupState.errors.name[0]}
              </p>
            )}
          </div>

          {accountType === "CUSTOMER" && (
          <div className="space-y-1">
            <label htmlFor="signup-nik" className="text-xs font-medium text-slate-700 block">
              Nomor Induk Kependudukan (NIK 16 Digit)
            </label>
            <input
              id="signup-nik"
              name="nik"
              type="text"
              inputMode="numeric"
              maxLength={16}
              required
              aria-required="true"
              aria-invalid={!!signupState?.errors?.nik}
              aria-describedby={signupState?.errors?.nik ? "signup-nik-error" : undefined}
              placeholder="16 digit angka sesuai KTP"
              className="w-full bg-slate-50/70 border border-slate-200/50 rounded-2xl px-3.5 py-2.5 text-xs font-mono font-medium text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#FF5A36] focus:ring-1 focus:ring-[#FF5A36] transition-all duration-150 min-h-[44px]"
            />
            {signupState?.errors?.nik ? (
              <p id="signup-nik-error" role="alert" className="text-[11px] text-rose-500 mt-1">
                {signupState.errors.nik[0]}
              </p>
            ) : (
              <p className="text-[10px] text-slate-400">
                Data NIK dienkripsi satu arah (UU PDP) untuk validasi gerbang konser.
              </p>
            )}
          </div>
          )}

          <div className="space-y-1">
            <label htmlFor="signup-email" className="text-xs font-medium text-slate-700 block">
              Email
            </label>
            <input
              id="signup-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              spellCheck={false}
              aria-required="true"
              aria-invalid={!!signupState?.errors?.email}
              aria-describedby={signupState?.errors?.email ? "signup-email-error" : undefined}
              placeholder="nama@email.com"
              className="w-full bg-slate-50/70 border border-slate-200/50 rounded-2xl px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-[#FF5A36] focus:ring-1 focus:ring-[#FF5A36] transition-all duration-150 min-h-[44px]"
            />
            {signupState?.errors?.email && (
              <p id="signup-email-error" role="alert" className="text-[11px] text-rose-500 mt-1">
                {signupState.errors.email[0]}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="signup-password" className="text-xs font-medium text-slate-700 block">
              Kata Sandi
            </label>
            <PasswordInput
              id="signup-password"
              name="password"
              autoComplete="new-password"
              aria-required="true"
              aria-invalid={!!signupState?.errors?.password}
              aria-describedby={
                signupState?.errors?.password
                  ? "signup-password-error signup-password-rules"
                  : "signup-password-rules"
              }
            />
            {signupState?.errors?.password && (
              <p id="signup-password-error" role="alert" className="text-[11px] text-rose-500 mt-1">
                {signupState.errors.password[0]}
              </p>
            )}
            <PasswordChecklist
              id="signup-password-rules"
              password={fields.password}
              name={fields.name}
              email={fields.email}
            />
          </div>

          <button
            type="submit"
            disabled={signupPending}
            className="w-full mt-2 py-3 px-4 bg-[#FF5A36] hover:bg-[#F04824] active:bg-[#E03C18] text-white text-xs font-bold rounded-2xl shadow-sm shadow-[#FF5A36]/20 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-1.5 cursor-pointer border-0 min-h-[46px]"
          >
            {signupPending ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Mendaftarkan...</span>
                <span className="sr-only">Sedang memproses pendaftaran</span>
              </>
            ) : (
              <>
                <span>Lanjut ke Verifikasi</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      )}

      {/* Footer Switcher */}
      <div className="mt-6 pt-4 border-t border-slate-100/60 text-center text-xs text-slate-500">
        <p>
          Sudah punya akun?{" "}
          <Link
            href="/login"
            className="text-[#FF5A36] hover:text-[#D43812] font-bold cursor-pointer transition min-h-[32px] inline-flex items-center"
          >
            Masuk di sini
          </Link>
        </p>
      </div>
    </div>
  );
}
