import { describe, expect, it, beforeEach } from "vitest";
import { checkRateLimit, resetRateLimitStore } from "@/lib/rate-limit";
import {
  assertNotSelfApproval,
  hasPermission,
  PERMISSIONS,
  SelfApprovalError,
} from "@/lib/rbac";
import {
  createUserSchema,
  loginSchema,
  updateSystemSettingsSchema,
} from "@/lib/validations";

describe("Milestone 2 — RBAC Matrix & Self-Approval Guards", () => {
  it("grants ADMIN full system administration and PO approval permissions", () => {
    expect(hasPermission("ADMIN", PERMISSIONS.ADMIN_USERS_MANAGE)).toBe(true);
    expect(hasPermission("ADMIN", PERMISSIONS.ADMIN_SETTINGS_MANAGE)).toBe(true);
    expect(hasPermission("ADMIN", PERMISSIONS.PO_APPROVE)).toBe(true);
    expect(hasPermission("ADMIN", PERMISSIONS.ADJUSTMENT_APPROVE_HIGH)).toBe(true);
  });

  it("restricts PURCHASE_MANAGER from Admin, PO self-approval, and GRN physical receiving", () => {
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.PR_APPROVE)).toBe(true);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.PO_CREATE)).toBe(true);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.SUPPLIER_WRITE)).toBe(true);

    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.ADMIN_USERS_MANAGE)).toBe(false);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.ADMIN_SETTINGS_MANAGE)).toBe(false);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.PO_APPROVE)).toBe(false);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.GRN_RECEIVE)).toBe(false);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL)).toBe(false);
  });

  it("restricts STOREKEEPER to physical operations without approvals or product editing", () => {
    expect(hasPermission("STOREKEEPER", PERMISSIONS.GRN_RECEIVE)).toBe(true);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.ISSUE_CREATE)).toBe(true);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.RETURN_CREATE)).toBe(true);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.TRANSFER_DISPATCH_RECEIVE)).toBe(true);

    expect(hasPermission("STOREKEEPER", PERMISSIONS.PRODUCT_WRITE)).toBe(false);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.PR_APPROVE)).toBe(false);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL)).toBe(false);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.GRN_VERIFY_DISCREPANCY)).toBe(false);
  });

  it("allows INVENTORY_MANAGER normal adjustment and transfer approvals but blocks high-threshold and PO approvals", () => {
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL)).toBe(true);
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.TRANSFER_APPROVE)).toBe(true);
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.GRN_VERIFY_DISCREPANCY)).toBe(true);

    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.ADJUSTMENT_APPROVE_HIGH)).toBe(false);
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.PO_APPROVE)).toBe(false);
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.ADMIN_USERS_MANAGE)).toBe(false);
  });

  it("enforces universal no-self-approval across all actors", () => {
    expect(() => assertNotSelfApproval("user-1", "user-2")).not.toThrow();
    expect(() => assertNotSelfApproval("user-1", "user-1")).toThrow(SelfApprovalError);
  });
});

describe("Milestone 2 — Zod Input Validation & Rate Limiter", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("validates login credentials and normalizes email case", () => {
    const valid = loginSchema.safeParse({
      email: "  Admin@StockFlow.Demo ",
      password: "AdminDemo@2026",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("admin@stockflow.demo");
    }

    const invalid = loginSchema.safeParse({
      email: "not-an-email",
      password: "123",
    });
    expect(invalid.success).toBe(false);
  });

  it("rejects weak passwords on user creation and invalid thresholds on system settings", () => {
    const weakUser = createUserSchema.safeParse({
      name: "Test User",
      email: "test@stockflow.demo",
      password: "short",
      role: "STOREKEEPER",
    });
    expect(weakUser.success).toBe(false);

    const badSettings = updateSystemSettingsSchema.safeParse({
      currencyCode: "INR",
      currencySymbol: "₹",
      adjustmentQtyThreshold: 0,
      adjustmentValueThreshold: -50,
    });
    expect(badSettings.success).toBe(false);

    const goodSettings = updateSystemSettingsSchema.safeParse({
      currencyCode: "inr",
      currencySymbol: "₹",
      adjustmentQtyThreshold: 25,
      adjustmentValueThreshold: 10000,
    });
    expect(goodSettings.success).toBe(true);
    if (goodSettings.success) {
      expect(goodSettings.data.currencyCode).toBe("INR");
    }
  });

  it("enforces sliding-window rate limits accurately", () => {
    const t0 = 1_000_000;
    expect(checkRateLimit("login:test@demo", 2, 60_000, t0).allowed).toBe(true);
    expect(checkRateLimit("login:test@demo", 2, 60_000, t0 + 1000).allowed).toBe(true);
    const blocked = checkRateLimit("login:test@demo", 2, 60_000, t0 + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Allowed again once window expires
    expect(checkRateLimit("login:test@demo", 2, 60_000, t0 + 61_000).allowed).toBe(true);
  });
});
