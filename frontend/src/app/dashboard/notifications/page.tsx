import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getNotificationsAction } from "./actions";
import NotificationsList from "./NotificationsList";

export default async function NotificationsPage() {
  const session = await getSession();
  if (!session?.userId) {
    redirect("/login");
  }

  const initial = (await getNotificationsAction(1)) ?? {
    items: [],
    total: 0,
    unread: 0,
    page: 1,
    pageSize: 20,
  };

  return (
    <div className="container max-w-3xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      <div className="border-b border-slate-200/80 pb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
          Notifikasi
        </h1>
        <p className="text-sm text-slate-500 mt-1 font-medium">
          Riwayat kabar pembelian tiket, resale, pemakaian tiket di gerbang,
          dan status pengajuan organizer.
        </p>
      </div>
      <NotificationsList initial={initial} />
    </div>
  );
}
