"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, History, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { logout } from "@/app/login/actions";

const NAV = [
  { href: "/admin/organizers", label: "Organizer", icon: Building2 },
  { href: "/admin/history", label: "Riwayat pembelian", icon: History },
  { href: "/admin/recovery", label: "Pemulihan akun", icon: KeyRound },
  { href: "/admin/admins", label: "Administrator", icon: ShieldCheck },
];

export default function AdminSidebar({ name, email }: { name: string; email: string }) {
  const pathname = usePathname();

  return (
    <aside className="md:sticky md:top-0 md:h-screen md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-black/[0.08] bg-[#FAF9F6] flex md:flex-col">
      <div className="flex items-center gap-2 px-4 md:px-5 h-14 md:h-16 shrink-0">
        <span className="font-extrabold text-xl tracking-tight">
          nftix<span className="text-[#FF5A36]">.</span>
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wider rounded-md bg-[#171717] text-white px-1.5 py-0.5">
          Admin
        </span>
      </div>

      <nav aria-label="Navigasi admin" className="flex md:flex-col gap-1 px-2 md:px-3 md:py-2 items-center md:items-stretch flex-1 overflow-x-auto">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition ${
                active ? "bg-[#FFF5F2] text-[#FF5A36]" : "text-[#736E65] hover:bg-stone-200/50 hover:text-[#171717]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="flex md:flex-col md:border-t border-black/[0.06] px-2 md:p-3 items-center md:items-stretch gap-2">
        <div className="hidden md:block px-2 min-w-0">
          <p className="text-sm font-semibold truncate">{name}</p>
          <p className="text-xs text-[#736E65] truncate">{email}</p>
        </div>
        <form action={logout}>
          <button
            type="submit"
            className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-[#736E65] hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Keluar</span>
          </button>
        </form>
      </div>
    </aside>
  );
}
