import { NextRequest, NextResponse } from "next/server";
import { buildSameOriginRedirectUrl } from "@/lib/redirect-url";

const SESSION_COOKIE_NAMES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
  "authjs.csrf-token",
  "__Host-authjs.csrf-token",
] as const;

export async function GET(request: NextRequest) {
  const target = buildSameOriginRedirectUrl(request, "/login");
  const reason =
    request.nextUrl.searchParams.get("reason") === "signed_out"
      ? "signed_out"
      : "session_updated";
  target.searchParams.set("reason", reason);

  const response = NextResponse.redirect(target);
  for (const name of SESSION_COOKIE_NAMES) {
    const requiresSecure = name.startsWith("__Secure-") || name.startsWith("__Host-");
    response.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      httpOnly: true,
      sameSite: "lax",
      secure: requiresSecure,
    });
  }
  return response;
}
