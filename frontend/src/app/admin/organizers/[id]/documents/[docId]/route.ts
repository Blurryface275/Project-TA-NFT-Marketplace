import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { backendFetch } from "@/lib/backend";

// Proxy dokumen organizer: browser tidak punya x-internal-key, jadi file diambil lewat server Next.
// Dokumen tidak pernah disajikan dari folder publik.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; docId: string }> },
) {
  const session = await getSession();
  if (!session?.userId || session.role !== "ADMIN") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const { id, docId } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(docId)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const res = await backendFetch(
    `/api/admin/organizers/${id}/documents/${docId}?adminUserId=${encodeURIComponent(String(session.userId))}`,
    { cache: "no-store" },
  );
  if (!res.ok || !res.body) {
    return new NextResponse("Dokumen tidak ditemukan", { status: res.status === 403 ? 403 : 404 });
  }

  // Hanya tipe yang diizinkan saat upload; selain itu dipaksa download supaya tidak dirender di origin ini
  const type = res.headers.get("content-type")?.split(";")[0].trim() ?? "";
  const safe = ["application/pdf", "image/jpeg", "image/png"].includes(type);

  return new NextResponse(res.body, {
    headers: {
      "Content-Type": safe ? type : "application/octet-stream",
      "Content-Disposition": safe ? "inline" : "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
