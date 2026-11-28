"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { formatTicketId } from "@/lib/utils";
import { markSoldListingsSeenAction, SoldListing } from "./actions";

const rupiah = (value: string | number | null) =>
  `Rp ${Number(value ?? 0).toLocaleString("id-ID")}`;

// Popup sekali tampil untuk penjual: tiket resale sudah terjual + dana bersih yang tercatat
export default function SellerPayoutModal({ sold }: { sold: SoldListing[] }) {
  const [open, setOpen] = useState(sold.length > 0);
  if (!open) return null;

  const close = () => {
    setOpen(false);
    void markSoldListingsSeenAction(sold.map((s) => s.id));
  };

  const total = sold.reduce((sum, s) => sum + Number(s.sellerProceeds ?? 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="seller-payout-title"
        className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-black/[0.08] p-6 space-y-4 text-left"
      >
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <h3 id="seller-payout-title" className="text-base font-bold text-[#171717]">
            Tiket resale Anda terjual
          </h3>
        </div>

        <div className="space-y-3 max-h-72 overflow-y-auto">
          {sold.map((s) => (
            <div
              key={s.id}
              className="p-3.5 rounded-xl bg-stone-50 border border-black/[0.08] space-y-1.5 text-xs"
            >
              <p className="font-bold text-[#171717]">
                Tiket #{formatTicketId(s.ticketCacheTokenId)} ·{" "}
                {s.ticketCache?.event?.eventName ?? "Event"}
              </p>
              <div className="flex justify-between text-[#736E65]">
                <span>Harga jual (terkunci)</span>
                <span className="font-semibold text-[#171717]">{rupiah(s.lockedPrice)}</span>
              </div>
              <div className="flex justify-between text-[#736E65]">
                <span>Biaya admin penjual</span>
                <span className="font-semibold text-rose-600">- {rupiah(s.sellerFee)}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-black/[0.06]">
                <span className="font-bold text-[#171717]">Dana diterima</span>
                <span className="font-extrabold text-[#FF5A36]">{rupiah(s.sellerProceeds)}</span>
              </div>
            </div>
          ))}
        </div>

        {sold.length > 1 && (
          <p className="text-sm font-bold text-[#171717] text-right">
            Total: {rupiah(total)}
          </p>
        )}

        <p className="text-[11px] text-[#736E65]">
          Simulasi Midtrans sandbox: dana dicatat di sistem, tidak ada pencairan uang sungguhan.
        </p>

        <div className="flex justify-end">
          <button
            type="button"
            autoFocus
            onClick={close}
            className="px-4 py-2 rounded-xl bg-[#D94520] hover:bg-[#BF3B19] text-white text-xs font-bold transition cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>
  );
}
