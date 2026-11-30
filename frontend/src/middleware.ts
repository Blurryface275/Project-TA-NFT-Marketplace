import { NextRequest, NextResponse } from "next/server";
import { decrypt } from "@/lib/jwt";

// 1. Tentukan rute privat dan rute publik
const protectedRoutes = ["/dashboard"];
const publicRoutes = ["/login", "/signup"]; // biar bisa dimasuki tanpa autentikasi dulu

export default async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const isProtectedRoute =
    (path.startsWith('/dashboard') && !path.startsWith("/dashboard/buy")) || path.startsWith("/admin"); // tujuannya biar customer bisa lihat buy ticket walaupn dia belum login
  const isPublicRoute = publicRoutes.includes(path);

  // 2. Baca cookie session langsung dari request
  const cookie = req.cookies.get("session")?.value;
  const session = await decrypt(cookie);
  const isAdminRoute = path.startsWith("/dashboard/admin");

  console.log(`🛡️ [Middleware] Mengakses: ${path} | Login: ${!!session?.userId}`);

  // 3. Jika rute diproteksi dan user belum login -> arahkan ke /login
  if (isProtectedRoute && !session?.userId) {
    console.log(`⛔ [Middleware] Akses ke ${path} ditolak! Redirect ke /login`);
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }

  // Panel admin (/admin) khusus role ADMIN; admin tidak memakai halaman /dashboard
  const isAdmin = session?.role?.toString().toUpperCase() === "ADMIN";
  if (path.startsWith("/admin") && !isAdmin) {
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
  }
  if (path.startsWith("/dashboard") && isAdmin) {
    return NextResponse.redirect(new URL("/admin", req.nextUrl));
  }

  // Proteksi route /dashboard/create-event khusus role organizer
  const isOrganizer = session?.role?.toString().toUpperCase() === "ORGANIZER";
  if (isAdminRoute && !isOrganizer) {
    console.log(
      `⛔ [Middleware] Akses ke /dashboard/create-event ditolak! User bukan organizer`,
    );
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
  }

  // Akun penyelenggara yang belum disetujui admin cuma boleh membuka halaman pengajuan
  const applyPath = "/dashboard/organizer/apply";
  const isPendingOrganizer =
    session?.role?.toString().toUpperCase() === "ORGANIZER_PENDING";
  if (isPendingOrganizer && path.startsWith("/dashboard") && !path.startsWith(applyPath)) {
    return NextResponse.redirect(new URL(applyPath, req.nextUrl));
  }

  // Organizer tidak boleh akses rute pembelian/tiket/resale customer
  const isCustomerOnlyRoute =
    path.startsWith("/dashboard/tickets") ||
    path.startsWith("/dashboard/orders") ||
    path.startsWith("/dashboard/resale") ||
    path.startsWith("/dashboard/flash-sale");
  if (isCustomerOnlyRoute && isOrganizer) {
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
  }
  // Akun pembeli tidak bisa mengajukan diri jadi organizer (akun penyelenggara didaftarkan terpisah)
  if (path.startsWith(applyPath) && !isPendingOrganizer) {
    return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
  }

  // 4. Jika user sudah login tapi membuka /login -> arahkan ke halaman sesuai peran
  if (isPublicRoute && session?.userId) {
    console.log(`↪️ [Middleware] User sudah login, redirect dari /login ke /dashboard`);
    return NextResponse.redirect(
      new URL(isAdmin ? "/admin" : isPendingOrganizer ? applyPath : "/dashboard", req.nextUrl),
    );
  }

  return NextResponse.next();
}

// 5. Matcher: Pastikan middleware HANYA berjalan di rute halaman,
// dan mengabaikan file statis seperti CSS, gambar, favicon, atau API
export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
