import { backendFetch } from "@/lib/backend";
import HomeClient from "./HomeClient";
import type { EventData } from "./dashboard/buy/BuyTicketCard";

export default async function HomePage() {
  let events: EventData[] = [];
  try {
    const res = await backendFetch("/api/events", { cache: "no-store" });
    if (res.ok) events = await res.json();
  } catch (err) {
    console.error("Gagal mengambil daftar event:", err);
  }
  return <HomeClient events={events} />;
}
