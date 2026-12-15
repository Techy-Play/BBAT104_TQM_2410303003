import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(),
}));

import { LoginForm } from "@/components/login-form";
import { Providers } from "@/components/providers";
import { InstallPwaButton } from "@/components/pwa-controls";
import { DEMO_ACCOUNTS, shouldRenderDemoPanel } from "@/lib/demo-accounts";
import { clearAllDeviceCache, getDeviceCache, setDeviceCache } from "@/lib/device-cache";
import { detectPwaPlatform, isStaticPwaAssetPath, PWA_PRECACHE_ASSETS } from "@/lib/pwa";
import { buildContentSecurityPolicy } from "@/lib/security-headers";

const ROOT_DIR = path.resolve(__dirname, "..");

describe("Milestone 8 — StockFlow PWA Branding, Manifest, Service Worker & Install UX", () => {
  it("provides a valid manifest.webmanifest matching StockFlow specifications", () => {
    const raw = fs.readFileSync(path.join(ROOT_DIR, "public/manifest.webmanifest"), "utf8");
    const manifest = JSON.parse(raw) as {
      name: string;
      short_name: string;
      description: string;
      start_url: string;
      scope: string;
      display: string;
      orientation: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
      shortcuts: Array<{ name: string; url: string }>;
    };

    expect(manifest.name).toBe("StockFlow – Inventory & Operations Management");
    expect(manifest.short_name).toBe("StockFlow");
    expect(manifest.description).toBe("Intelligent Inventory and Operations Management System");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.orientation).toBe("any");
    expect(manifest.theme_color).toBe("#090909");
    expect(manifest.background_color).toBe("#090909");

    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png", sizes: "192x192" }),
        expect.objectContaining({ src: "/icons/icon-512.png", sizes: "512x512" }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512.png",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );

    expect(manifest.shortcuts.map((s) => s.url)).toEqual(
      expect.arrayContaining(["/dashboard", "/products", "/products?focus=search"]),
    );
  });

  it("contains all generated brand images, PNG icons, and multi-size favicon.ico", () => {
    const pngPaths = [
      "public/brand/stockflow-logo.png",
      "public/brand/stockflow-mark.png",
      "public/icons/icon-192.png",
      "public/icons/icon-512.png",
      "public/icons/icon-maskable-512.png",
      "public/icons/apple-touch-icon.png",
    ];

    for (const rel of pngPaths) {
      const buf = fs.readFileSync(path.join(ROOT_DIR, rel));
      expect(buf.length).toBeGreaterThan(1000);
      // PNG magic bytes: 89 50 4E 47
      expect(Array.from(buf.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }

    const icoBuf = fs.readFileSync(path.join(ROOT_DIR, "public/favicon.ico"));
    expect(icoBuf.length).toBeGreaterThan(100);
    // ICO header: reserved=0x0000, type=0x0001
    expect(Array.from(icoBuf.subarray(0, 4))).toEqual([0x00, 0x00, 0x01, 0x00]);
  });

  it("strictly limits static cache eligibility and keeps API/authenticated/RSC traffic out of CacheStorage", () => {
    expect(isStaticPwaAssetPath("/_next/static/chunks/app.js")).toBe(true);
    expect(isStaticPwaAssetPath("/icons/icon-192.png")).toBe(true);
    expect(isStaticPwaAssetPath("/brand/stockflow-mark.png")).toBe(true);
    expect(isStaticPwaAssetPath("/manifest.webmanifest")).toBe(true);
    expect(isStaticPwaAssetPath("/favicon.ico")).toBe(true);

    expect(isStaticPwaAssetPath("/api/inventory/issues")).toBe(false);
    expect(isStaticPwaAssetPath("/api/auth/session")).toBe(false);
    expect(isStaticPwaAssetPath("/_next/data/build-1/products.json")).toBe(false);
    expect(isStaticPwaAssetPath("/products", "?_rsc=abc12")).toBe(false);
    expect(isStaticPwaAssetPath("/inventory")).toBe(false);
    expect(isStaticPwaAssetPath("/login")).toBe(false);

    expect(PWA_PRECACHE_ASSETS).toContain("/offline");

    const swSource = fs.readFileSync(path.join(ROOT_DIR, "public/sw.js"), "utf8");
    expect(swSource).toContain('request.method !== "GET"');
    expect(swSource).toContain('path.startsWith("/api/")');
    expect(swSource).toContain('cache.match("/offline")');
    expect(swSource).toContain("caches.delete");
  });

  it("detects iOS Safari install guidance vs Android/desktop browser capabilities cleanly", () => {
    const iosSafari = detectPwaPlatform(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      false,
    );
    expect(iosSafari.platform).toBe("ios");
    expect(iosSafari.isIosSafari).toBe(true);
    expect(iosSafari.showIosGuide).toBe(true);

    const iosInstalled = detectPwaPlatform(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      true,
    );
    expect(iosInstalled.showIosGuide).toBe(false);

    const androidChrome = detectPwaPlatform(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      false,
    );
    expect(androidChrome.platform).toBe("android");
    expect(androidChrome.showIosGuide).toBe(false);
  });

  it("permits same-origin Service Worker and Web App Manifest in strict CSP", () => {
    const csp = buildContentSecurityPolicy(false);
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
  });

  it("renders shadcn login-05 branding, demo credentials panel toggle, and visitor install slot", () => {
    const withDemo = renderToStaticMarkup(
      React.createElement(
        Providers,
        null,
        React.createElement(LoginForm, {
          showDemoPanel: true,
          demoAccounts: DEMO_ACCOUNTS,
        }),
      ),
    );
    expect(withDemo).toContain("Welcome to StockFlow");
    expect(withDemo).toContain("/brand/stockflow-mark.png");
    expect(withDemo).toContain("Multi-User Demo Accounts");
    expect(withDemo).toContain("mega3ac");
    expect(withDemo).toContain("storekeeper@stockflow.demo");

    const withoutDemo = renderToStaticMarkup(
      React.createElement(
        Providers,
        null,
        React.createElement(LoginForm, {
          showDemoPanel: false,
          demoAccounts: [],
        }),
      ),
    );
    expect(withoutDemo).toContain("Welcome to StockFlow");
    expect(withoutDemo).toContain("Install App");
    expect(withoutDemo).not.toContain("Multi-User Demo Accounts");
    expect(withoutDemo).not.toContain("AdminDemo@2026");
  });

  it("renders a visible Install App button across header, sidebar, and login even when native prompt has not fired", () => {
    for (const variant of ["header", "sidebar", "login"] as const) {
      const html = renderToStaticMarkup(
        React.createElement(
          Providers,
          null,
          React.createElement(InstallPwaButton, { variant }),
        ),
      );
      expect(html).toContain("Install App");
      expect(html).toContain("<button");
    }
  });

  it("shows stakeholder demo accounts across Preview, local, and Production unless disabled via ENABLE_DEMO_PANEL=false", () => {
    expect(
      shouldRenderDemoPanel({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        ENABLE_DEMO_PANEL: "true",
      }),
    ).toBe(true);
    expect(shouldRenderDemoPanel({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toBe(true);
    expect(shouldRenderDemoPanel({ NODE_ENV: "development" })).toBe(true);
    expect(
      shouldRenderDemoPanel({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        ENABLE_DEMO_PANEL: "false",
      }),
    ).toBe(false);
    expect(
      shouldRenderDemoPanel({
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
        ENABLE_DEMO_PANEL: "false",
      }),
    ).toBe(false);
    expect(DEMO_ACCOUNTS.map((a) => a.username)).toEqual([
      "superadmin",
      "mega3ac",
      "tz_admin",
      "manager1",
      "cashier1",
      "auditor1",
      "client1",
      "vendor1",
      "purchase1",
      "storekeeper1",
    ]);
  });

  it("configures system theme default and explicit light/dark scrollbar CSS variables", () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, "src/app/globals.css"), "utf8");
    expect(css).toContain("color-scheme: light;");
    expect(css).toContain("--scrollbar-thumb: #d4d4d8;");
    expect(css).toContain("color-scheme: dark;");
    expect(css).toContain("--scrollbar-thumb: #2e2e2e;");
    expect(css).toContain("scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);");

    const layoutSrc = fs.readFileSync(path.join(ROOT_DIR, "src/app/layout.tsx"), "utf8");
    expect(layoutSrc).toContain('colorScheme: "light dark"');
    expect(layoutSrc).toContain("prefers-color-scheme: dark");
  });

  it("caches UI reads on device with TTL expiry and wipes cleanly on sign-out", () => {
    clearAllDeviceCache();
    setDeviceCache("quick:sensor", { totalCount: 2 }, 5000);
    expect(getDeviceCache<{ totalCount: number }>("quick:sensor")).toEqual({ totalCount: 2 });

    setDeviceCache("expired-key", { ok: true }, -10);
    expect(getDeviceCache("expired-key")).toBeNull();

    clearAllDeviceCache();
    expect(getDeviceCache("quick:sensor")).toBeNull();
  });
});
