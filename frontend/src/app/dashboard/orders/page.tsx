import { backendFetch } from "@/lib/backend";
import { getSession } from "@/lib/session";
import { redirect } from "next/navigation";
import OrdersList, { OrderItem } from "./OrdersList";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ order_id?: string }>;
}) {
  const session = await getSession();
  // order_id dikirim dari Snap onPending atau dari redirect "finish" Midtrans
  const { order_id: watchOrderId } = await searchParams;

  // Proteksi halaman (wajib login)
  if (!session?.userId) {
    redirect("/login");
  }

  const walletAddress = (session?.walletAddress as string) || "";
  let initialOrders: OrderItem[] = [];

  // Ambil riwayat order dari endpoint backend yang baru kamu buat
  if (walletAddress) {
    try {
      const res = await backendFetch(
        `/api/tickets/my-orders/${walletAddress}`,
        { cache: "no-store" }, // Data selalu real-time
      );
      if (res.ok) {
        initialOrders = await res.json();
      }
    } catch (err) {
      console.error("[ORDERS PAGE] Gagal mengambil daftar pesanan:", err);
    }
  }

  return (
    <div className="container max-w-5xl mx-auto px-4 py-8 sm:py-12 space-y-8">
      <div className="border-b border-slate-200/80 pb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
          Riwayat Transaksi
        </h1>
        <p className="text-sm text-slate-500 mt-1 font-medium">
          Daftar seluruh pesanan tiket Midtrans, status pembayaran real-time, dan rincian biaya platform resmi.
        </p>
      </div>

      {/* Oper data ke komponen interaktif client */}
      <OrdersList
        key={watchOrderId || "all"}
        initialOrders={initialOrders}
        walletAddress={walletAddress}
        watchOrderId={watchOrderId}
      />
    </div>
  );
}
