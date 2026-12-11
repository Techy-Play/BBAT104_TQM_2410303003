import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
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
});
