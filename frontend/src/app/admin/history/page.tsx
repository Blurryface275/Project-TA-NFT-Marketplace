import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";
import { backendMessage } from "@/lib/organizer";
import HistoryClient, {
  type AdminHistoryEventOption,
  type AdminPurchaseHistoryItem,
} from "./HistoryClient";

async function getAdminPurchaseHistory(adminUserId: string): Promise<{
  events: AdminHistoryEventOption[];
  items: AdminPurchaseHistoryItem[];
  error?: string;
}> {
  try {
    const res = await backendFetch(
      `/api/tickets/admin/purchase-history?adminUserId=${encodeURIComponent(adminUserId)}`,
      { cache: "no-store" },
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        events: [],
        items: [],
        error: backendMessage(data, "Gagal memuat riwayat pembelian tiket."),
      };
    }
    return {
      events: Array.isArray(data?.events) ? data.events : [],
      items: Array.isArray(data?.items) ? data.items : [],
    };
  } catch {
    return {
      events: [],
      items: [],
      error: "Gagal menghubungi server backend.",
    };
  }
}

export default async function AdminHistoryPage() {
  const session = await getSession();
  const { events, items, error } = await getAdminPurchaseHistory(
    String(session?.userId ?? ""),
  );

  return (
    <div className="max-w-6xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Riwayat pembelian tiket
        </h1>
        <p className="text-sm text-[#736E65]">
          Catatan waktu pembelian tiket oleh customer langsung dari timestamp blok
          blockchain Sepolia. Filter penjualan secara global maupun per event.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="text-sm rounded-xl px-4 py-3 border bg-rose-50 border-rose-200 text-rose-700"
        >
          {error}
        </p>
      )}

      <HistoryClient initialEvents={events} initialItems={items} />
    </div>
  );
}

