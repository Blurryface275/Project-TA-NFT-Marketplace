"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  ExternalLink,
  Filter,
  RefreshCw,
  Search,
  Ticket,
} from "lucide-react";

export type AdminHistoryEventOption = {
  id: number;
  onChainEventId: string | null;
  eventName: string;
};

export type AdminPurchaseHistoryItem = {
  tokenId: number;
  eventsId: number;
  eventName: string;
  categoryName: string;
  originalPrice: number;
  ownerWallet: string;
  ownerName: string;
  ownerEmail: string | null;
  purchasedAt: string | null;
  purchasedAtSource: "blockchain" | "cache";
  txHash: string | null;
  used: boolean;
};

function formatWibDateTime(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
  return `${formatted} WIB`;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function formatTokenId(tokenId: number): string {
  const s = String(tokenId);
  return s.length === 9 ? `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}` : s;
}

export default function HistoryClient({
  initialEvents,
  initialItems,
}: {
  initialEvents: AdminHistoryEventOption[];
  initialItems: AdminPurchaseHistoryItem[];
}) {
  const router = useRouter();
  const [selectedEventId, setSelectedEventId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return initialItems.filter((item) => {
      if (selectedEventId !== "all" && String(item.eventsId) !== selectedEventId) {
        return false;
      }
      if (!query) return true;
      return (
        item.ownerName.toLowerCase().includes(query) ||
        (item.ownerEmail?.toLowerCase().includes(query) ?? false) ||
        item.eventName.toLowerCase().includes(query) ||
        item.categoryName.toLowerCase().includes(query) ||
        String(item.tokenId).includes(query)
      );
    });
  }, [initialItems, selectedEventId, searchQuery]);

  const totalRevenue = useMemo(
    () => filteredItems.reduce((sum, item) => sum + (item.originalPrice || 0), 0),
    [filteredItems],
  );

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  return (
    <div className="space-y-5">
      {/* Filter & Summary Bar */}
      <div className="rounded-2xl border border-black/[0.08] bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end gap-3">
          <div className="flex-1 min-w-[220px] space-y-1.5">
            <label
              htmlFor="event-filter"
              className="text-xs font-semibold text-[#171717] flex items-center gap-1.5"
            >
              <Filter className="w-3.5 h-3.5 text-[#FF5A36]" />
              <span>Filter penjualan event</span>
            </label>
            <select
              id="event-filter"
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full rounded-xl border border-black/[0.08] bg-[#FAF9F6] px-3 py-2.5 text-sm font-medium text-[#171717] outline-none focus:border-[#FF5A36]"
            >
              <option value="all">
                Semua event (Global — {initialItems.length} tiket)
              </option>
              {initialEvents.map((ev) => (
                <option key={ev.id} value={String(ev.id)}>
                  {ev.eventName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[220px] space-y-1.5">
            <label
              htmlFor="history-search"
              className="text-xs font-semibold text-[#171717] flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5 text-[#736E65]" />
              <span>Cari customer / ID tiket</span>
            </label>
            <input
              id="history-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Nama, email, kategori, atau ID tiket..."
              className="w-full rounded-xl border border-black/[0.08] bg-[#FAF9F6] px-3 py-2.5 text-sm text-[#171717] placeholder:text-[#736E65]/70 outline-none focus:border-[#FF5A36]"
            />
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.08] bg-[#FAF9F6] hover:bg-stone-200/60 px-4 py-2.5 text-xs font-semibold text-[#171717] transition cursor-pointer shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Muat ulang</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-black/[0.06]">
          <div className="rounded-xl bg-[#FAF9F6] border border-black/[0.06] px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-medium text-[#736E65]">
              Total tiket terjual
            </span>
            <span className="text-base font-extrabold text-[#171717]">
              {filteredItems.length} tiket
            </span>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] border border-black/[0.06] px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-medium text-[#736E65]">
              Total nilai penjualan
            </span>
            <span className="text-base font-extrabold text-[#FF5A36]">
              {formatRupiah(totalRevenue)}
            </span>
          </div>
        </div>
      </div>

      {/* Purchase History Table */}
      <div className="rounded-2xl border border-black/[0.08] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-black/[0.08] bg-[#FAF9F6] text-[#736E65] font-semibold">
                <th className="py-3.5 px-4 whitespace-nowrap">
                  Waktu Pembelian (WIB)
                </th>
                <th className="py-3.5 px-4 whitespace-nowrap">ID Tiket</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Customer</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Event</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Kategori</th>
                <th className="py-3.5 px-4 whitespace-nowrap text-right">
                  Harga
                </th>
                <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-3.5 px-4 whitespace-nowrap">On-Chain</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-10 px-4 text-center text-sm text-[#736E65]"
                  >
                    Belum ada transaksi pembelian tiket untuk filter ini.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr
                    key={item.tokenId}
                    className="hover:bg-[#FAF9F6]/80 transition-colors"
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-semibold text-[#171717]">
                        <Clock className="w-3.5 h-3.5 text-[#FF5A36] shrink-0" />
                        <span>{formatWibDateTime(item.purchasedAt)}</span>
                      </div>
                      <span className="text-[10px] text-[#736E65] pl-5 block">
                        {item.purchasedAtSource === "blockchain"
                          ? "Timestamp blok Sepolia"
                          : "Timestamp cache DB"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-[#171717] bg-[#F7F5EE] px-2 py-1 rounded-md border border-black/[0.06]">
                        <Ticket className="w-3 h-3 text-[#736E65]" />#
                        {formatTokenId(item.tokenId)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#171717]">
                        {item.ownerName}
                      </p>
                      {item.ownerEmail && (
                        <p className="text-[11px] text-[#736E65]">
                          {item.ownerEmail}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#171717]">
                      {item.eventName}
                    </td>
                    <td className="py-3.5 px-4 text-[#736E65] font-medium">
                      {item.categoryName}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-right font-bold text-[#171717]">
                      {formatRupiah(item.originalPrice)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {item.used ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-700 border border-stone-200">
                          Sudah dipakai
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Aktif
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {item.txHash ? (
                        <a
                          href={`https://sepolia.etherscan.io/tx/${item.txHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono font-semibold text-[#FF5A36] hover:underline"
                        >
                          <span>Etherscan</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-[#736E65]">-</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

