import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getSupabaseEnv, isSupabaseConfigured } from "@/lib/supabase/config";

function getJwtExpFromCookies(request: NextRequest): number | null {
  try {
    const authCookies = request.cookies
      .getAll()
      .filter((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"))
      .sort((a, b) => a.name.localeCompare(b.name));

    if (authCookies.length === 0) return null;

    let combined = authCookies.map((c) => c.value).join("");
    if (combined.startsWith("base64-")) {
      const b64 = combined.slice(7).replace(/-/g, "+").replace(/_/g, "/");
      combined = atob(b64);
    }

    const parsed = JSON.parse(combined) as { access_token?: string };
    const token = parsed?.access_token;
    if (!token || typeof token !== "string") return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payloadB64 + "=".repeat((4 - (payloadB64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!isSupabaseConfigured()) {
    if (pathname === "/login") {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const isAuthRoute = pathname === "/login";
  const isPublicTrackRoute = pathname.startsWith("/track/");
  const isApiRoute = pathname.startsWith("/api/");
  const isPwaAsset =
    pathname === "/sw.js" ||
    pathname === "/manifest.json" ||
    pathname.startsWith("/icons/");

  const hasSupabaseSession = request.cookies
    .getAll()
    .some(
      (c) =>
        c.name.startsWith("sb-") &&
        c.name.includes("auth-token") &&
        c.value.length > 10
    );

  if (
    !hasSupabaseSession &&
    !isAuthRoute &&
    !isPublicTrackRoute &&
    !isApiRoute &&
    !isPwaAsset
  ) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Giữ tốc độ 0ms khi JWT vẫn còn hạn > 2 phút; chỉ gọi Supabase SSR refresh khi sắp/đã hết hạn
  if (hasSupabaseSession && !isApiRoute && !isPwaAsset) {
    const exp = getJwtExpFromCookies(request);
    const nowSec = Math.floor(Date.now() / 1000);
    if (exp === null || exp - nowSec < 120) {
      let response = NextResponse.next({ request });
      const { url, anonKey } = getSupabaseEnv();
      const supabase = createServerClient(url, anonKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(
            cookiesToSet: {
              name: string;
              value: string;
              options: CookieOptions;
            }[]
          ) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value)
            );
            response = NextResponse.next({ request });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      });
      await supabase.auth.getUser().catch(() => null);
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
