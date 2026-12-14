import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as sessionResetGet } from "@/app/api/auth/session-reset/route";
import {
  NAV_SAFETY_TIMEOUT_MS,
  NAV_SHOW_DELAY_MS,
  normalizeRouteKey,
} from "@/components/navigation-progress";
import { buildSameOriginRedirectUrl } from "@/lib/redirect-url";

describe("Milestone 7 — Auth Redirect Origin & Navigation Progress Key Tests", () => {
  it("preserves custom ports and forwarded HTTPS origins instead of defaulting to localhost:3000", () => {
    const customPortReq = new NextRequest("http://localhost:3000/products?q=bolt", {
      headers: { host: "localhost:3015" },
    });
    const redirectedLogin = buildSameOriginRedirectUrl(customPortReq, "/login");
    expect(redirectedLogin.origin).toBe("http://localhost:3015");
    expect(redirectedLogin.pathname).toBe("/login");

    const vercelPreviewReq = new NextRequest("http://localhost:3000/login", {
      headers: {
        "x-forwarded-host": "stockflow-git-develop.vercel.app",
        "x-forwarded-proto": "https",
      },
    });
    const redirectedHome = buildSameOriginRedirectUrl(vercelPreviewReq, "/");
    expect(redirectedHome.origin).toBe("https://stockflow-git-develop.vercel.app");
    expect(redirectedHome.pathname).toBe("/");
  });

  it("normalizes Next.js pathname + searchParams identically to window.location routes", () => {
    expect(normalizeRouteKey("/products", "")).toBe("/products");
    expect(normalizeRouteKey("/products", "q=MC-BLT-M10")).toBe(
      "/products?q=MC-BLT-M10",
    );
    expect(normalizeRouteKey("/products", "?q=MC-BLT-M10")).toBe(
      "/products?q=MC-BLT-M10",
    );
    expect(NAV_SHOW_DELAY_MS).toBe(80);
    expect(NAV_SAFETY_TIMEOUT_MS).toBe(8000);
  });

  it("clears only auth session/csrf cookies with matching Secure, HttpOnly, and SameSite attributes", async () => {
    const req = new NextRequest("http://localhost:3000/api/auth/session-reset", {
      headers: {
        "x-forwarded-host": "preview.stockflow.test",
        "x-forwarded-proto": "https",
        cookie: "stockflow-theme=dark; authjs.session-token=stale; __Secure-authjs.session-token=stale",
      },
    });

    const res = await sessionResetGet(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://preview.stockflow.test/login?reason=session_updated",
    );

    const setCookies = res.cookies.getAll();
    expect(setCookies.map((c) => c.name)).toEqual([
      "authjs.session-token",
      "__Secure-authjs.session-token",
      "next-auth.session-token",
      "__Secure-next-auth.session-token",
      "authjs.csrf-token",
      "__Host-authjs.csrf-token",
    ]);
    expect(setCookies.some((c) => c.name === "stockflow-theme")).toBe(false);

    for (const c of setCookies) {
      expect(c.value).toBe("");
      expect(c.path).toBe("/");
      expect(c.maxAge).toBe(0);
      expect(c.httpOnly).toBe(true);
      expect(c.sameSite).toBe("lax");
      const expectedSecure = c.name.startsWith("__Secure-") || c.name.startsWith("__Host-");
      expect(Boolean(c.secure)).toBe(expectedSecure);
    }
  });
});
