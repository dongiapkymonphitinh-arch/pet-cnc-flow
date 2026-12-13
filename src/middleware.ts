import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!isSupabaseConfigured()) {
    if (pathname === "/login") {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const isAuthRoute = pathname === "/login";
  const isApiRoute = pathname.startsWith("/api/");
  const isPwaAsset =
    pathname === "/sw.js" ||
    pathname === "/manifest.json" ||
    pathname.startsWith("/icons/");

  // Kiểm tra cookie phiên Supabase tại Edge (0ms — tránh gọi mạng trùng lặp sang Hàn Quốc mỗi lần chuyển tab).
  // Xác thực chặt chẽ auth.getUser() vẫn chạy ở Server Layout & từng API Route.
  const hasSupabaseSession = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token") && c.value.length > 10);

  if (!hasSupabaseSession && !isAuthRoute && !isApiRoute && !isPwaAsset) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
