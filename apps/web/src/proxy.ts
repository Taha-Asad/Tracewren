import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildContentSecurityPolicy, generateNonce } from "./lib/csp";

const SESSION_TOKEN_REGEX = /^[a-f0-9]{64}$/i;
const PROTECTED_PREFIXES = ["/workspace", "/settings", "/onboarding", "/api/github"];

function isProtected(pathname: string): boolean {
  if (pathname === "/workspace/new" || pathname.startsWith("/workspace/new/")) return false;
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isProtected(pathname)) {
    const sessionToken = request.cookies.get("caulvyn_session")?.value?.trim() || "";
    if (!SESSION_TOKEN_REGEX.test(sessionToken)) {
      if (pathname.startsWith("/api/github")) {
        return NextResponse.json(
          { ok: false, verified: false, error: "Authentication session is required." },
          { status: 401 },
        );
      }
      const loginUrl = new URL("/auth/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  // NFR-05: per-request nonce. Next.js reads the request CSP header and nonces its own scripts.
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy(nonce, { development: process.env.NODE_ENV === "development" });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return response;
}

export const config = {
  matcher: [
    // Auth-protected routes always run the proxy, prefetches included.
    { source: "/workspace/:path*" },
    { source: "/settings/:path*" },
    { source: "/onboarding/:path*" },
    { source: "/api/github/:path*" },
    {
      // Every page for the CSP; skips other API routes, static assets, images, the favicon and prefetches.
      source: "/((?!api|_next/static|_next/image|favicon.ico|\\.well-known).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
