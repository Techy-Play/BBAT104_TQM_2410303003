import { Prisma } from "@prisma/client";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { formatInteger, formatUtcDateTime } from "@/lib/format";
import {
  handleApiError,
  resolveDecisionSchema,
  resolveMaterialIssueSchema,
  ValidationError,
} from "@/lib/validations";
import {
  InsufficientStockError,
  isTransientTransactionError,
  runStockTransaction,
} from "@/server/stock-engine";

function makePrismaError(code: string, message: string, target?: string[]) {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: "6.6.0",
    meta: target ? { target } : undefined,
  });
}

describe("Milestone 7.4 — DEF-01, DEF-02, and OBS-01 Regression Tests", () => {
  describe("DEF-01: Transaction timeout/transient resilience & error handling", () => {
    it("recovers cleanly on transient P2028 pre-commit failure and never retries domain errors", async () => {
      let attempts = 0;
      const recovered = await runStockTransaction(
        async () => "RETURN_CREATED",
        {
          maxAttempts: 3,
          runTx: async (cb) => {
            attempts += 1;
            if (attempts === 1) {
              throw makePrismaError("P2028", "Transaction already closed: timeout exceeded");
            }
            return cb({} as Prisma.TransactionClient);
          },
        },
      );
      expect(recovered).toBe("RETURN_CREATED");
      expect(attempts).toBe(2);

      // Domain/stock errors must fail immediately without retry
      let domainAttempts = 0;
      await expect(
        runStockTransaction(async () => "OK", {
          maxAttempts: 3,
          runTx: async () => {
            domainAttempts += 1;
            throw new InsufficientStockError("Insufficient stock");
          },
        }),
      ).rejects.toThrow(InsufficientStockError);
      expect(domainAttempts).toBe(1);
    });

    it("surfaces exhausted transient errors and maps them to HTTP 503 instead of hiding failures", async () => {
      const p2028 = makePrismaError("P2028", "Unable to start a transaction in the given time");
      expect(isTransientTransactionError(p2028)).toBe(true);

      await expect(
        runStockTransaction(async () => "NEVER", {
          maxAttempts: 2,
          runTx: async () => {
            throw p2028;
          },
        }),
      ).rejects.toThrow("Unable to start a transaction in the given time");

      const res503 = handleApiError(p2028);
      expect(res503.status).toBe(503);
      const body503 = await res503.json();
      expect(body503.error).toContain("No stock was modified");

      const res400 = handleApiError(new ValidationError("Meaningful reason required"));
      expect(res400.status).toBe(400);
    });
  });

  describe("DEF-02: Deterministic SSR hydration formatting", () => {
    it("renders identical UTC timestamp markup and locale-pinned integer strings across SSR and initial client hydration", () => {
      const iso = "2026-12-11T10:50:13.389Z";
      expect(formatUtcDateTime(iso)).toBe("2026-12-11 10:50:13 UTC");
      expect(formatInteger(25000)).toBe("25,000");

      const htmlA = renderToStaticMarkup(React.createElement(FormattedDateTime, { value: iso }));
      const htmlB = renderToStaticMarkup(React.createElement(FormattedDateTime, { value: iso }));
      expect(htmlA).toBe("2026-12-11 10:50:13 UTC");
      expect(htmlA).toBe(htmlB);
    });
  });

  describe("OBS-01: Material issue rejection reason validation", () => {
    it("rejects missing, blank, or overly short rejection reasons and accepts meaningful reasons", () => {
      expect(resolveMaterialIssueSchema.safeParse({ decision: "REJECT" }).success).toBe(false);
      expect(
        resolveMaterialIssueSchema.safeParse({ decision: "REJECT", rejectionReason: "    " })
          .success,
      ).toBe(false);
      expect(
        resolveMaterialIssueSchema.safeParse({ decision: "REJECT", rejectionReason: "no" }).success,
      ).toBe(false);

      expect(
        resolveMaterialIssueSchema.safeParse({
          decision: "REJECT",
          rejectionReason: "Exceeds quarterly maintenance budget",
        }).success,
      ).toBe(true);
      expect(resolveMaterialIssueSchema.safeParse({ decision: "APPROVE" }).success).toBe(true);

      // M4: Unified resolveDecisionSchema (PR, PO, Adjustment, Transfer) requires >= 5 char rejection reason
      expect(resolveDecisionSchema.safeParse({ decision: "REJECT" }).success).toBe(false);
      expect(
        resolveDecisionSchema.safeParse({ decision: "REJECT", rejectionReason: "bad" }).success,
      ).toBe(false);
      expect(
        resolveDecisionSchema.safeParse({
          decision: "REJECT",
          rejectionReason: "Vendor quote expired before approval",
        }).success,
      ).toBe(true);
      expect(resolveDecisionSchema.safeParse({ decision: "APPROVE" }).success).toBe(true);
    });
  });
});
