import { describe, expect, it } from "vitest";
import {
  assertRecordStore,
  ForbiddenError,
  hasPermission,
  PERMISSIONS,
  requireStoreScope,
  type StoreScopedActor,
} from "@/lib/rbac";

function makeActor(overrides: Partial<StoreScopedActor> = {}): StoreScopedActor {
  return {
    storeId: "store-sf-main",
    storeStatus: "ACTIVE",
    isSuperAdmin: false,
    ...overrides,
  };
}

describe("M14.2 — Multi-Tenant Governance & Store Isolation", () => {
  it("separates Platform Super Admin permissions from Store Admin permissions", () => {
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.PLATFORM_STORES_MANAGE)).toBe(true);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.PLATFORM_STATS_VIEW)).toBe(true);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.TQM_VIEW)).toBe(true);

    // Super Admin must NOT receive routine store-level editing permissions
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.PRODUCT_WRITE)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.PO_CREATE)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.POS_SELL)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.TQM_WRITE)).toBe(false);

    // Store Admin must NEVER have platform administration permissions
    expect(hasPermission("ADMIN", PERMISSIONS.PLATFORM_STORES_MANAGE)).toBe(false);
    expect(hasPermission("ADMIN", PERMISSIONS.PLATFORM_STATS_VIEW)).toBe(false);
    expect(hasPermission("ADMIN", PERMISSIONS.PLATFORM_AUDIT_VIEW)).toBe(false);
    expect(hasPermission("ADMIN", PERMISSIONS.ADMIN_USERS_MANAGE)).toBe(true);
  });

  it("enforces store scope and rejects suspended stores", () => {
    const sfAdmin = makeActor({ storeId: "store-sf-main", storeStatus: "ACTIVE" });
    expect(requireStoreScope(sfAdmin)).toBe("store-sf-main");

    const unassigned = makeActor({ storeId: null });
    expect(() => requireStoreScope(unassigned)).toThrow(ForbiddenError);

    const suspended = makeActor({ storeId: "store-tz-001", storeStatus: "SUSPENDED" });
    expect(() => requireStoreScope(suspended)).toThrow(ForbiddenError);
  });

  it("blocks cross-store record access for Store Admins while allowing matching store", () => {
    const tzAdmin = makeActor({ storeId: "store-tz-001" });

    expect(() => assertRecordStore(tzAdmin, "store-tz-001", "product")).not.toThrow();
    expect(() => assertRecordStore(tzAdmin, "store-sf-main", "product")).toThrow(ForbiddenError);
    expect(() => assertRecordStore(tzAdmin, null, "product")).toThrow(ForbiddenError);
  });
});
