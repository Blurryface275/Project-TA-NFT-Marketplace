"use client";

import { useEffect, useState } from "react";
import { resolveIpfsUrl } from "@/lib/utils";
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  Receipt,
  ArrowUpRight,
  ExternalLink,
  Ticket,
} from "lucide-react";
import { checkOrderStatusAction } from "../buy/actions";
import Link from "next/link";

export interface OrderItem {
  id: string;
  amount: number;
  totalPrice: number | string;
  adminFee: number | string;
  status: "pending" | "minting" | "paid" | "failed" | "cancelled" | "refunded";
  createdAt: string;
  midtransTransactionId: string | null;
  txHash?: string | null;
  ticketCategory: {
    id: string;
    name: string;
    price: number | string;
    event?: {
      id: number;
      eventName: string;
      location?: string;
      imageIpfsCid?: string | null;
    };
  };
}

interface OrdersListProps {
  initialOrders: OrderItem[];
  walletAddress: string;
  // Order yang baru dibayar (dari Snap / redirect Midtrans): statusnya dipantau otomatis
  watchOrderId?: string;
}

type OrderStatusResult = Awaited<ReturnType<typeof checkOrderStatusAction>>;
const FINAL_STATUSES = ["paid", "failed", "cancelled", "refunded"];
const POLL_INTERVAL_MS = 3000;
// Loket Snap 10 menit + waktu minting di Sepolia
const POLL_LIMIT_MS = 12 * 60 * 1000;

export default function OrdersList({
  initialOrders,
  walletAddress,
  watchOrderId,
}: OrdersListProps) {
  const [orders, setOrders] = useState<OrderItem[]>(initialOrders);
  const [filter, setFilter] = useState<string>("all");
  const [checkingOrderId, setCheckingOrderId] = useState<string | null>(null);
  const [watch, setWatch] = useState<{ status: string; message?: string } | null>(
    watchOrderId ? { status: "pending" } : null,
  );

  const applyStatus = (orderId: string, res: OrderStatusResult) => {
    if (!res.success || !res.status) return;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: res.status,
              midtransTransactionId:
                res.midtransTransactionId || o.midtransTransactionId,
              txHash: res.txHash ?? o.txHash,
            }
          : o,
      ),
    );
  };

  // Pantau order yang baru dibayar sampai statusnya final, lalu tampilkan notifikasi
  useEffect(() => {
    if (!watchOrderId) return;
    let stopped = false;
    const startedAt = Date.now();

    (async () => {
      while (!stopped && Date.now() - startedAt < POLL_LIMIT_MS) {
        const res = await checkOrderStatusAction(watchOrderId).catch(
          () => null,
        );
        if (stopped) return;
        if (res?.success) {
          applyStatus(watchOrderId, res);
          setWatch({ status: res.status, message: res.message });
          if (FINAL_STATUSES.includes(res.status)) return;
        } else {
          // Satu kegagalan tidak menghentikan pemantauan: dicoba lagi di putaran berikutnya
          setWatch({
            status: "unknown",
            message: "Koneksi ke server terganggu. Status akan dicek ulang otomatis.",
          });
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    })();

    return () => {
      stopped = true;
    };
  }, [watchOrderId]);

  const formatRupiah = (val: number | string) => {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(Number(val) || 0);
  };

  const handleRefreshStatus = async (orderId: string) => {
    setCheckingOrderId(orderId);
    try {
      applyStatus(orderId, await checkOrderStatusAction(orderId));
    } catch (e) {
      console.error("Failed to check order status:", e);
    } finally {
      setCheckingOrderId(null);
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (filter === "all") return true;
    if (filter === "failed") {
      return o.status === "failed" || o.status === "refunded";
    }
    return o.status === filter;
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "paid":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Lunas</span>
          </span>
        );
      case "minting":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#FFFBEB] text-[#92400E] border border-[#FEF3C7]">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Lunas, tiket sedang diterbitkan</span>
          </span>
        );
      case "pending":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#FFFBEB] text-[#92400E] border border-[#FEF3C7]">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Menunggu pembayaran</span>
          </span>
        );
      case "refunded":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
            <span>Dana dikembalikan (transaksi gagal)</span>
          </span>
        );
      case "cancelled":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-stone-100 text-[#736E65] border border-stone-200">
            <XCircle className="w-3.5 h-3.5" />
            <span>Dibatalkan</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
            <span>Tidak berhasil</span>
          </span>
        );
    }
  };

  const watchBanner = (() => {
    if (!watch) return null;
    const failed = ["failed", "cancelled", "refunded", "unknown"].includes(watch.status);
    if (watch.status === "paid") {
      return {
        tone: "bg-emerald-50 border-emerald-200 text-emerald-800",
        Icon: CheckCircle2,
        title: "Pembayaran berhasil!",
        text: "Tiket sudah diterbitkan dan masuk ke dompetmu.",
      };
    }
    if (failed) {
      return {
        tone: "bg-rose-50 border-rose-200 text-rose-700",
        Icon: XCircle,
        title:
          watch.status === "unknown"
            ? "Status pesanan belum bisa dicek"
            : "Pembayaran tidak berhasil",
        text:
          watch.message ||
          (watch.status === "refunded"
            ? "Tiket gagal diterbitkan, dana dikembalikan otomatis."
            : "Pembayaran dibatalkan atau kedaluwarsa."),
      };
    }
    return {
      tone: "bg-amber-50 border-amber-200 text-amber-900",
      Icon: RefreshCw,
      title:
        watch.status === "minting"
          ? "Pembayaran diterima, tiket sedang diterbitkan…"
          : "Menunggu pembayaran…",
      text:
        watch.status === "minting"
          ? "Proses di blockchain butuh beberapa detik."
          : "Selesaikan pembayaran di halaman simulasi Midtrans. Status di sini diperbarui otomatis.",
    };
  })();

  return (
    <div className="space-y-6">
      {watchBanner && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-start gap-3 p-4 rounded-2xl border ${watchBanner.tone}`}
        >
          <watchBanner.Icon
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              watch && !FINAL_STATUSES.includes(watch.status) && watch.status !== "unknown"
                ? "animate-spin"
                : ""
            }`}
            aria-hidden="true"
          />
          <div className="space-y-1 text-sm">
            <p className="font-bold">{watchBanner.title}</p>
            <p className="text-xs">{watchBanner.text}</p>
            {watch?.status === "paid" && (
              <Link
                href="/dashboard/tickets"
                className="inline-flex items-center gap-1 text-xs font-bold underline"
              >
                <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Lihat di Tiket Saya</span>
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Editorial Filter Capsule Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-black/[0.08] pb-4">
        {[
          { key: "all", label: "Semua bukti pembelian" },
          { key: "paid", label: "Paid" },
          { key: "pending", label: "Pending" },
          { key: "failed", label: "Failed / Refunded" },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
              filter === f.key
                ? "bg-[#D94520] text-white border-[#D94520] shadow-xs"
                : "bg-white text-[#736E65] border-black/[0.08] hover:border-black/20 hover:text-[#171717]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Receipts List */}
      {filteredOrders.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-dashed border-stone-200 bg-white space-y-3">
          <Receipt className="w-10 h-10 mx-auto text-stone-300" />
          <h3 className="font-bold text-[#171717] text-sm">Belum ada pesanan</h3>
          <p className="text-xs text-[#736E65]">
            Bukti pembelian lewat Midtrans akan muncul di sini.
          </p>
          <div className="pt-2">
            <Link
              href="/dashboard/buy"
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs font-bold transition"
            >
              <span>Jelajahi event</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredOrders.map((order) => (
            <div
              key={order.id}
              className="p-6 rounded-2xl bg-white border border-black/[0.08] shadow-xs hover:border-black/15 transition-all space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-3.5">
                <div className="space-y-0.5">
                  <span className="font-mono text-xs font-bold text-[#171717] block">
                    Receipt #{order.id}
                  </span>
                  <span className="text-[11px] text-[#736E65]">
                    {new Date(order.createdAt).toLocaleString("id-ID")} WIB
                  </span>
                </div>
                <div>{getStatusBadge(order.status)}</div>
              </div>

              {/* Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs items-center">
                <div className="flex items-center gap-3.5">
                  {(() => {
                    const thumbSrc = resolveIpfsUrl(
                      order.ticketCategory?.event?.imageIpfsCid,
                    );

                    return thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={
                          order.ticketCategory?.event?.eventName ||
                          "Gambar event"
                        }
                        className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover border border-black/[0.08] shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-black/[0.08] shrink-0 bg-gradient-to-br from-[#FAF9F6] to-stone-100 flex items-center justify-center text-[#736E65]">
                        <Ticket className="w-6 h-6 text-[#D94520]/70" />
                      </div>
                    );
                  })()}
                  <div className="min-w-0">
                    <span className="text-[#736E65] block text-[10px] font-bold uppercase tracking-wider">
                      Event dan kategori:
                    </span>
                    <span className="font-extrabold text-[#171717] text-sm mt-0.5 block truncate">
                      {order.ticketCategory?.event?.eventName ||
                        "Event pilihan"}
                    </span>
                    <span className="text-[#D94520] block font-bold mt-0.5">
                      {order.ticketCategory?.name} ({order.amount}x Pass)
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[#736E65] block text-[10px] font-bold uppercase tracking-wider">
                    Rincian:
                  </span>
                  <span className="text-[#171717] block mt-0.5 font-medium">
                    Face Value: {formatRupiah(Number(order.totalPrice) - Number(order.adminFee))}
                  </span>
                  <span className="text-[#736E65] block text-[11px]">
                    Platform Fee: {formatRupiah(order.adminFee)}
                  </span>
                </div>

                <div className="sm:text-right">
                  <span className="text-[#736E65] block text-[10px] font-bold uppercase tracking-wider">
                    Total:
                  </span>
                  <span className="text-lg font-extrabold text-[#171717] font-mono mt-0.5 block">
                    {formatRupiah(order.totalPrice)}
                  </span>
                </div>
              </div>

              {order.status === "paid" && (order.txHash || walletAddress) && (
                <div className="pt-3 flex justify-end border-t border-black/[0.06]">
                  <a
                    href={
                      order.txHash
                        ? `https://sepolia.etherscan.io/tx/${order.txHash}`
                        : `https://sepolia.etherscan.io/address/${walletAddress}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-black/[0.08] bg-white hover:bg-stone-50 text-xs font-bold text-[#171717] hover:text-[#D94520] transition shadow-xs"
                  >
                    <span>
                      {order.txHash
                        ? "Lihat Transaksi Sepolia"
                        : "Lihat Dompet di Sepolia"}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-[#D94520]" />
                  </a>
                </div>
              )}

              {order.status === "pending" && (
                <div className="pt-2 flex justify-end border-t border-black/[0.06]">
                  <button
                    type="button"
                    onClick={() => handleRefreshStatus(order.id)}
                    disabled={checkingOrderId === order.id}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-black/[0.08] bg-white hover:bg-stone-50 text-xs font-bold text-[#171717] transition shadow-xs cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#D94520] ${
                        checkingOrderId === order.id ? "animate-spin" : ""
                      }`}
                    />
                    <span>Perbarui status pembayaran</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
