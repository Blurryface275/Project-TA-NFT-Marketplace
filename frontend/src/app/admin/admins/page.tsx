import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import { backendMessage, formatDate } from "@/lib/organizer";
import { CreateAdminForm, ToggleAdminButton } from "./AdminsClient";

type AdminAccount = {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
  createdAt: string | null;
  isSelf: boolean;
};

async function getAdmins(adminUserId: string): Promise<{ items: AdminAccount[]; error?: string }> {
  try {
    const res = await backendFetch(`/api/admin/admins?adminUserId=${encodeURIComponent(adminUserId)}`, {
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { items: [], error: backendMessage(data, "Gagal memuat daftar admin.") };
    return { items: data as AdminAccount[] };
  } catch {
    return { items: [], error: "Gagal menghubungi server backend." };
  }
}

export default async function AdminAccountsPage() {
  // Layout /admin sudah memastikan role ADMIN
  const session = await getSession();
  const { items, error } = await getAdmins(String(session?.userId ?? ""));

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Kelola administrator</h1>
        <p className="text-sm text-[#736E65]">
          Tambah admin baru atau nonaktifkan admin. Admin tidak dihapus supaya jejak verifikasi
          organizer tetap tercatat.
        </p>
      </div>

      <CreateAdminForm />

      <section aria-labelledby="admin-list-title" className="space-y-3">
        <h2 id="admin-list-title" className="font-bold">
          Daftar administrator ({items.length})
        </h2>
        {error && (
          <p role="alert" className="text-sm rounded-lg px-3 py-2 border bg-rose-50 border-rose-200 text-rose-700">
            {error}
          </p>
        )}
        <ul className="divide-y divide-black/[0.06] rounded-2xl border border-black/[0.08] bg-white">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold truncate">
                  {a.name}
                  {a.isSelf && <span className="ml-2 text-xs font-medium text-[#736E65]">(kamu)</span>}
                </p>
                <p className="text-sm text-[#736E65] truncate">{a.email}</p>
                <p className="text-xs text-[#736E65]">Ditambahkan {formatDate(a.createdAt)}</p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`text-xs font-bold rounded-full px-2.5 py-1 border ${
                    a.isActive
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-stone-100 text-stone-600 border-stone-200"
                  }`}
                >
                  {a.isActive ? "Aktif" : "Nonaktif"}
                </span>
                {!a.isSelf && <ToggleAdminButton adminId={a.id} isActive={a.isActive} />}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
