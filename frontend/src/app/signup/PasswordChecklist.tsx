import { Check, X } from "lucide-react";

// Cermin aturan backend/src/common/password-policy.ts (NIST SP 800-63B-4 + wajib angka dan simbol).
// Daftar password umum hanya dicek di backend saat daftar.
const MIN = 15;
const MAX = 64;
const MAX_BYTES = 72;
const SERVICE_WORDS = ["nftix", "tiketnft", "nftticket"];

type Props = { id: string; password: string; name: string; email: string };

export function PasswordChecklist({ id, password, name, email }: Props) {
  const length = [...password].length;
  const lower = password.toLowerCase();
  const words = [...SERVICE_WORDS, name, ...name.split(/\s+/), email.split("@")[0]]
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 4);

  const rules = [
    { label: `Minimal ${MIN} karakter (${length}/${MIN})`, ok: length >= MIN },
    {
      label: `Maksimal ${MAX} karakter`,
      ok: length <= MAX && new TextEncoder().encode(password).length <= MAX_BYTES,
    },
    {
      label: "Tidak memuat nama, email, atau nama layanan",
      ok: !words.some((w) => lower.includes(w)),
    },
    { label: "Bukan satu karakter yang diulang", ok: !/^(.)\1+$/.test(lower) },
    { label: "Memuat minimal 1 angka", ok: /\p{N}/u.test(password) },
    // Simbol = karakter selain huruf, angka, dan spasi
    { label: "Memuat minimal 1 simbol (mis. ! # @ ?)", ok: /[^\p{L}\p{N}\s]/u.test(password) },
  ];

  const allOk = rules.every((r) => r.ok);
  const strength = !allOk ? "lemah" : length >= 20 ? "kuat" : "cukup";
  const strengthColor =
    strength === "kuat" ? "text-emerald-600" : strength === "cukup" ? "text-amber-600" : "text-rose-500";
  const empty = password.length === 0;

  return (
    <div id={id} aria-live="polite" className="mt-1.5 space-y-1 text-[11px]">
      {!empty && (
        <p className="text-slate-600">
          Kekuatan kata sandi: <span className={`font-semibold ${strengthColor}`}>{strength}</span>
        </p>
      )}
      <ul className="space-y-0.5">
        {rules.map((r) => {
          const color = empty ? "text-slate-400" : r.ok ? "text-emerald-600" : "text-rose-500";
          const Icon = !empty && !r.ok ? X : Check;
          return (
            <li key={r.label} className={`flex items-center gap-1.5 ${color}`}>
              <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{r.label}</span>
              <span className="sr-only">{empty ? "" : r.ok ? "terpenuhi" : "belum terpenuhi"}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-slate-400">
        Boleh pakai spasi. Kalimat panjang yang mudah diingat lebih aman daripada kata acak pendek.
      </p>
    </div>
  );
}
