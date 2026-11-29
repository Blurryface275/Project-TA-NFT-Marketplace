import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import AdminSidebar from "./AdminSidebar";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Middleware sudah menyaring, ini lapis kedua di server
  const session = await getSession();
  if (!session?.userId) redirect("/login");
  if (session.role !== "ADMIN") redirect("/dashboard");

  return (
    <div className="min-h-screen bg-[#F7F5EE] text-[#171717] md:flex">
      <AdminSidebar name={(session.name as string) || "Admin"} email={(session.email as string) || ""} />
      <main className="flex-1 min-w-0 px-4 py-6 sm:px-8 sm:py-10">{children}</main>
    </div>
  );
}
