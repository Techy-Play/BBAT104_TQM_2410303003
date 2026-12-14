import { Prisma } from "@prisma/client";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(),
}));

import { LoginForm } from "@/components/login-form";
import { Providers } from "@/components/providers";
import { DEMO_ACCOUNTS, isDemoPanelEnabled } from "@/lib/demo-accounts";
import {
  checkDistributedRateLimit,
  getClientIp,
  isDistributedRateLimitConfigured,
  resetRateLimitStore,
} from "@/lib/rate-limit";
import { buildContentSecurityPolicy, getSecurityHeaders } from "@/lib/security-headers";
import { runStockTransaction } from "@/server/stock-engine";

describe("Milestone 7.7 — Production Hardening Unit Tests (REL-03, REL-05, REL-06, REL-07)", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  describe("REL-03: Demo panel environment gating & bundle isolation", () => {
    it("is disabled by default and hard-disabled in Vercel Production even if ENABLE_DEMO_PANEL is true", () => {
      expect(isDemoPanelEnabled({})).toBe(false);
      expect(isDemoPanelEnabled({ NODE_ENV: "production" })).toBe(false);
      expect(
        isDemoPanelEnabled({
          NODE_ENV: "production",
          VERCEL_ENV: "production",
          ENABLE_DEMO_PANEL: "true",
        }),
      ).toBe(false);
      expect(
        isDemoPanelEnabled({
          NODE_ENV: "production",
          VERCEL_ENV: "preview",
          ENABLE_DEMO_PANEL: "true",
        }),
      ).toBe(true);
      expect(
        isDemoPanelEnabled({
          NODE_ENV: "development",
          ENABLE_DEMO_PANEL: "true",
        }),
      ).toBe(true);
    });

    it("omits demo emails, passwords, and instructions from rendered /login HTML when disabled", () => {
      const disabledHtml = renderToStaticMarkup(
        React.createElement(
          Providers,
          null,
          React.createElement(LoginForm, { showDemoPanel: false, demoAccounts: [] }),
        ),
      );
      expect(disabledHtml).toContain("Sign in to your account");
      expect(disabledHtml).not.toContain("Multi-User Demo Accounts");
      expect(disabledHtml).not.toContain("admin@stockflow.demo");
      expect(disabledHtml).not.toContain("AdminDemo@2026");

      const enabledHtml = renderToStaticMarkup(
        React.createElement(
          Providers,
          null,
          React.createElement(LoginForm, {
            showDemoPanel: true,
            demoAccounts: DEMO_ACCOUNTS,
          }),
        ),
      );
      expect(enabledHtml).toContain("Multi-User Demo Accounts");
      expect(enabledHtml).toContain("mega3ac");
      expect(enabledHtml).toContain("mega3ac@stockflow.demo");
    });
  });

  describe("REL-05: Production HTTP security headers & CSP", () => {
    it("emits HSTS, nosniff, DENY, Referrer-Policy, Permissions-Policy, and strict production CSP", () => {
      const headers = getSecurityHeaders(false);
      const map = Object.fromEntries(headers.map((h) => [h.key, h.value]));

      expect(map["Strict-Transport-Security"]).toContain("max-age=63072000");
      expect(map["X-Content-Type-Options"]).toBe("nosniff");
      expect(map["X-Frame-Options"]).toBe("DENY");
      expect(map["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
      expect(map["Permissions-Policy"]).toContain("camera=()");

      const csp = buildContentSecurityPolicy(false);
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("form-action 'self'");
      expect(csp).not.toContain("'unsafe-eval'");
    });
  });

  describe("REL-06: Document-number collision retry vs. idempotencyKey non-retry", () => {
    it("retries transient grnNumber collision cleanly while failing immediately on idempotencyKey collision", async () => {
      let docAttempts = 0;
      const result = await runStockTransaction(async () => "GRN_OK", {
        maxAttempts: 3,
        runTx: async (cb) => {
          docAttempts += 1;
          if (docAttempts === 1) {
            throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
              code: "P2002",
              clientVersion: "6.6.0",
              meta: { target: ["grnNumber"] },
            });
          }
          return cb({} as Prisma.TransactionClient);
        },
      });
      expect(result).toBe("GRN_OK");
      expect(docAttempts).toBe(2);

      let idemAttempts = 0;
      await expect(
        runStockTransaction(async () => "NEVER", {
          maxAttempts: 3,
          runTx: async () => {
            idemAttempts += 1;
            throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
              code: "P2002",
              clientVersion: "6.6.0",
              meta: { target: ["idempotencyKey"] },
            });
          },
        }),
      ).rejects.toThrow("Unique constraint failed");
      expect(idemAttempts).toBe(1);
    });
  });

  describe("REL-07: Optional Upstash distributed rate limiting & graceful fallback", () => {
    it("extracts client IP safely and falls back to memory when Upstash env vars are unset", async () => {
      const headers = new Headers({
        "x-forwarded-for": "203.0.113.10, 10.0.0.1",
      });
      expect(getClientIp(headers)).toBe("203.0.113.10");
      expect(getClientIp(new Headers())).toBe("unknown");
      expect(isDistributedRateLimitConfigured({})).toBe(false);

      const first = await checkDistributedRateLimit("export:user1", 1, 60_000, {
        env: {},
        nowMs: 1_000_000,
      });
      expect(first.allowed).toBe(true);
      expect(first.backend).toBe("memory");

      const second = await checkDistributedRateLimit("export:user1", 1, 60_000, {
        env: {},
        nowMs: 1_001_000,
      });
      expect(second.allowed).toBe(false);
      expect(second.backend).toBe("memory");
    });

    it("enforces Upstash Redis REST pipeline rate limiting and falls back gracefully on Upstash failure", async () => {
      const env = {
        UPSTASH_REDIS_REST_URL: "https://mock-upstash.example",
        UPSTASH_REDIS_REST_TOKEN: "mock-token",
      };
      expect(isDistributedRateLimitConfigured(env)).toBe(true);

      let calls = 0;
      const fakeFetch: typeof fetch = async (url) => {
        const s = String(url);
        if (s.endsWith("/pipeline")) {
          calls += 1;
          return new Response(
            JSON.stringify([{ result: calls }, { result: calls === 1 ? -1 : 45000 }]),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      };

      const r1 = await checkDistributedRateLimit("login:ip:1.2.3.4", 2, 60_000, {
        env,
        fetchImpl: fakeFetch,
      });
      const r2 = await checkDistributedRateLimit("login:ip:1.2.3.4", 2, 60_000, {
        env,
        fetchImpl: fakeFetch,
      });
      const r3 = await checkDistributedRateLimit("login:ip:1.2.3.4", 2, 60_000, {
        env,
        fetchImpl: fakeFetch,
      });

      expect(r1).toMatchObject({ allowed: true, backend: "upstash" });
      expect(r2).toMatchObject({ allowed: true, backend: "upstash" });
      expect(r3).toMatchObject({ allowed: false, backend: "upstash" });
      expect(r3.retryAfterSeconds).toBeGreaterThan(0);

      // Network failure falls back safely to memory instead of blocking requests
      const failingFetch: typeof fetch = async () => {
        throw new Error("ECONNREFUSED");
      };
      const fallback = await checkDistributedRateLimit("login:ip:1.2.3.5", 2, 60_000, {
        env,
        fetchImpl: failingFetch,
      });
      expect(fallback).toMatchObject({ allowed: true, backend: "memory" });
    });
  });
});
