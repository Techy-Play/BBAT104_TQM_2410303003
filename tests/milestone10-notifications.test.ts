import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  notification: {
    createMany: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  user: {
    findMany: vi.fn(),
  },
  product: {
    findMany: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

import {
  checkAndNotifyLowStock,
  emitNotificationsToUsers,
  markAllNotificationsRead,
  markNotificationRead,
  notifySupplierUsers,
} from "@/server/notifications";

describe("Notification Bell Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deduplicates recipients and uses skipDuplicates for idempotent eventKeys", async () => {
    mockPrisma.notification.createMany.mockResolvedValue({ count: 1 });

    const count = await emitNotificationsToUsers(
      [
        { id: "user-1", role: "PURCHASE_MANAGER" },
        { id: "user-1", role: "PURCHASE_MANAGER" },
      ],
      {
        category: "PROCUREMENT",
        title: "Approved PR Ready for PO",
        message: "PR-1001 is approved.",
        href: "/purchases",
        entityType: "PurchaseRequest",
        entityId: "pr-1",
        eventKey: "pr-ready-po:pr-1",
      },
    );

    expect(count).toBe(1);
    expect(mockPrisma.notification.createMany).toHaveBeenCalledTimes(1);
    const callArg = mockPrisma.notification.createMany.mock.calls[0]?.[0];
    expect(callArg.skipDuplicates).toBe(true);
    expect(callArg.data).toHaveLength(1);
    expect(callArg.data[0].roleContext).toBe("Purchase Manager");
    expect(callArg.data[0].eventKey).toBe("pr-ready-po:pr-1");
  });

  it("scopes supplier notifications strictly to active users of that supplierId", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ id: "sup-user-1", role: "SUPPLIER" }]);
    mockPrisma.notification.createMany.mockResolvedValue({ count: 1 });

    await notifySupplierUsers("supplier-A", {
      category: "SUPPLIER",
      title: "New Purchase Order",
      message: "PO-1024 has been assigned to you.",
      href: "/portal/supplier",
      entityType: "PurchaseOrder",
      entityId: "po-1",
      eventKey: "supplier-new-po:po-1",
    });

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith({
      where: {
        role: "SUPPLIER",
        supplierId: "supplier-A",
        isActive: true,
      },
      select: { id: true, role: true },
    });
  });

  it("prevents marking another user's notification as read", async () => {
    mockPrisma.notification.findFirst.mockResolvedValue(null);

    const res = await markNotificationRead("user-B", "notif-owned-by-user-A");
    expect(res).toBeNull();
    expect(mockPrisma.notification.update).not.toHaveBeenCalled();
  });

  it("marks all unread notifications as read only for the requesting userId", async () => {
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 3 });

    const res = await markAllNotificationsRead("user-1");
    expect(res).toEqual({ markedCount: 3 });
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", isRead: false },
      data: expect.objectContaining({ isRead: true }),
    });
  });

  it("emits Critical Stock Alert (Admin + Inventory Manager) when stock hits 0 and Low Stock Alert (Inventory Manager) at reorder level", async () => {
    mockPrisma.product.findMany.mockResolvedValue([
      {
        id: "prod-0",
        storeId: "store-sf-main",
        sku: "SKU-000",
        name: "Zero Unit Item",
        minStockLevel: 10,
        stockBalances: [{ quantityOnHand: 0 }],
      },
      {
        id: "prod-low",
        storeId: "store-tz-001",
        sku: "SKU-LOW",
        name: "Wireless Mouse",
        minStockLevel: 15,
        stockBalances: [{ quantityOnHand: 12 }],
      },
    ]);
    mockPrisma.user.findMany
      .mockResolvedValueOnce([
        { id: "admin-1", role: "ADMIN", storeId: "store-sf-main" },
        { id: "inv-1", role: "INVENTORY_MANAGER", storeId: "store-sf-main" },
      ])
      .mockResolvedValueOnce([
        { id: "inv-tz", role: "INVENTORY_MANAGER", storeId: "store-tz-001" },
      ]);
    mockPrisma.notification.createMany.mockResolvedValue({ count: 2 });

    await checkAndNotifyLowStock(["prod-0", "prod-low"]);

    expect(mockPrisma.user.findMany).toHaveBeenNthCalledWith(1, {
      where: { role: { in: ["ADMIN", "INVENTORY_MANAGER"] }, isActive: true, storeId: "store-sf-main" },
      select: { id: true, role: true, storeId: true },
    });
    expect(mockPrisma.user.findMany).toHaveBeenNthCalledWith(2, {
      where: { role: { in: ["INVENTORY_MANAGER"] }, isActive: true, storeId: "store-tz-001" },
      select: { id: true, role: true, storeId: true },
    });
  });
});
