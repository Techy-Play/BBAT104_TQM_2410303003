import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { buildSameOriginRedirectUrl } from "@/lib/redirect-url";

const { auth } = NextAuth(authConfig);

const PUBLIC_PATHS = [
  "/login",
  "/offline",
  "/api/auth",
  "/api/health",
  "/manifest.webmanifest",
  "/sw.js",
  "/icons",
  "/brand",
];

export default auth((req) => {
  const { pathname, search, searchParams } = req.nextUrl;

  if (
    PUBLIC_PATHS.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    if (pathname === "/login" && req.auth?.user && !searchParams.get("reason")) {
      return NextResponse.redirect(buildSameOriginRedirectUrl(req, "/"));
    }
    return NextResponse.next();
  }

  if (!req.auth?.user) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    const loginUrl = buildSameOriginRedirectUrl(req, "/login");
    loginUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|brand/).*)",
  ],
};
