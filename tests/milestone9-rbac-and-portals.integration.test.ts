import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  ALL_PERMISSION_VALUES,
  hasPermission,
  type Permission,
} from "@/lib/rbac";
import { resolveEffectiveAccess } from "@/server/rbac-service";
import { applyStockMovements, generateDocumentNumber } from "@/server/stock-engine";
import { findDemoUserOrThrow } from "./helpers/demo-users";

// Mutable active actor identifier (username or email) for route handler integration tests
const activeSessionState = vi.hoisted(() => ({
  identifier: "mega3ac",
}));

vi.mock("@/lib/auth", async () => {
  const [{ prisma: db }, rbacMod, rbacService] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/rbac"),
    import("@/server/rbac-service"),
  ]);

  const requireAuthMock = async (
    requiredPermission?: Permission | Permission[],
    contextMeta?: { resource?: string; allowPendingPasswordReset?: boolean },
  ) => {
    const dbUser = await db.user.findFirst({
      where: {
        OR: [
          { email: activeSessionState.identifier },
          { username: activeSessionState.identifier },
        ],
      },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        role: true,
        customRoleId: true,
        storeId: true,
        supplierId: true,
        isActive: true,
        mustChangePassword: true,
        tokenVersion: true,
      },
    });
    if (!dbUser || !dbUser.isActive) {
      throw new rbacMod.AuthError("Session invalid or deactivated.");
    }
    const effective = await rbacService.resolveEffectiveAccess(dbUser);
    if (!effective.roleActive) {
      throw new rbacMod.ForbiddenError("Assigned role has been deactivated.");
    }
    if (dbUser.mustChangePassword && !contextMeta?.allowPendingPasswordReset) {
      throw new rbacMod.ForbiddenError("Password change required before performing this action.");
    }

    if (requiredPermission) {
      const requiredList = Array.isArray(requiredPermission)
        ? requiredPermission
        : [requiredPermission];
      const allowed = requiredList.some((perm) =>
        rbacMod.hasPermission(dbUser.role, perm, effective.permissions),
      );
      if (!allowed) {
        throw new rbacMod.ForbiddenError("Insufficient permissions for this action.");
      }
    }

    return {
      id: dbUser.id,
      email: dbUser.email,
      username: dbUser.username,
      name: dbUser.name,
      role: dbUser.role,
      customRoleId: dbUser.customRoleId,
      storeId: dbUser.storeId,
      isSuperAdmin: dbUser.role === "SUPER_ADMIN",
      customRoleCode: effective.roleCode,
      customRoleName: effective.roleLabel,
      supplierId: dbUser.supplierId,
      permissions: effective.permissions,
      defaultRoute: effective.defaultRoute,
      mustChangePassword: dbUser.mustChangePassword,
      tokenVersion: dbUser.tokenVersion,
    };
  };

  return {
    AuthError: rbacMod.AuthError,
    ForbiddenError: rbacMod.ForbiddenError,
    requireStoreScope: rbacMod.requireStoreScope,
    assertRecordStore: rbacMod.assertRecordStore,
    requireAuth: requireAuthMock,
    getSessionActor: async () => requireAuthMock(),
  };
});

import { POST as createCustomRoleRoute } from "@/app/api/admin/roles/route";
import { PATCH as updateCustomRoleRoute } from "@/app/api/admin/roles/[id]/route";
import {
  GET as getCustomerOrdersRoute,
  POST as createCustomerOrderRoute,
} from "@/app/api/customer/orders/route";
import {
  DELETE as cancelCustomerOrderRoute,
  PATCH as resolveCustomerOrderRoute,
} from "@/app/api/customer/orders/[id]/route";
import { POST as createPosReturnRoute } from "@/app/api/pos/returns/route";
import { POST as createPosSaleRoute } from "@/app/api/pos/sales/route";
import {
  GET as getSupplierDispatchesRoute,
  POST as createSupplierDispatchRoute,
} from "@/app/api/supplier/dispatches/route";
import { createGoodsReceiptOp } from "@/server/procurement";

describe("Milestone 9 (M3/M6/M7) — Dynamic RBAC, Password Gate & Stakeholder Portal Isolation", () => {
  const testRunTag = `M9T-${Date.now()}`;
  const createdProductIds: string[] = [];
  const createdRoleIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdPosReturnIds: string[] = [];
  const createdPosSaleIds: string[] = [];
  const createdCustomerOrderIds: string[] = [];
  const createdGrnIds: string[] = [];
  const createdPoIds: string[] = [];
  const createdDispatchIds: string[] = [];

  let whMainId!: string;
  let categoryId!: string;
  let supplierId!: string;
  let otherSupplierId!: string;
  let testProductId!: string;

  beforeAll(async () => {
    const [wh, cat, suppliers, admin] = await Promise.all([
      prisma.warehouse.findFirstOrThrow({ where: { code: "WH-MAIN" } }),
      prisma.category.findFirstOrThrow(),
      prisma.supplier.findMany({ where: { status: "ACTIVE" }, take: 2 }),
      findDemoUserOrThrow("ADMIN"),
    ]);

    whMainId = wh.id;
    categoryId = cat.id;
    const primarySupplier = suppliers[0];
    if (!primarySupplier) {
      throw new Error("Expected at least one ACTIVE seeded supplier.");
    }
    supplierId = primarySupplier.id;
    otherSupplierId = suppliers[1]?.id ?? primarySupplier.id;

    const product = await prisma.product.create({
      data: {
        storeId: wh.storeId,
        sku: `${testRunTag}-SKU`,
        name: `M9 Portal Verification Item ${testRunTag}`,
        categoryId,
        unit: "PCS",
        costPrice: 50,
        weightedAvgCost: 50,
        sellingPrice: 120,
        minStockLevel: 5,
        reorderQty: 20,
        status: "ACTIVE",
        createdById: admin.id,
      },
    });
    testProductId = product.id;
    createdProductIds.push(product.id);

    // Seed exact 10 units opening stock via atomic stock ledger
    await prisma.$transaction(async (tx) => {
      await applyStockMovements(tx, [
        {
          productId: product.id,
          warehouseId: whMainId,
          type: "OPENING_STOCK",
          quantityDelta: 10,
          unitCost: 50,
          referenceDocType: "PRODUCT_INIT",
          referenceDocId: product.id,
          referenceCode: testRunTag,
          reason: "M3 integration test opening stock",
          performedById: admin.id,
        },
      ]);
    });
  });

  afterAll(async () => {
    if (createdDispatchIds.length > 0) {
      await prisma.supplierDispatch.deleteMany({ where: { id: { in: createdDispatchIds } } });
    }
    if (createdGrnIds.length > 0) {
      await prisma.goodsReceipt.deleteMany({ where: { id: { in: createdGrnIds } } });
    }
    if (createdPoIds.length > 0) {
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: createdPoIds } } });
    }
    if (createdCustomerOrderIds.length > 0) {
      await prisma.customerOrder.deleteMany({ where: { id: { in: createdCustomerOrderIds } } });
    }
    if (createdPosReturnIds.length > 0) {
      await prisma.posReturn.deleteMany({ where: { id: { in: createdPosReturnIds } } });
    }
    if (createdPosSaleIds.length > 0) {
      await prisma.posSale.deleteMany({ where: { id: { in: createdPosSaleIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdRoleIds.length > 0) {
      await prisma.customRole.deleteMany({ where: { id: { in: createdRoleIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.stockMovement.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.stockBalance.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    const staleM9Products = await prisma.product.findMany({
      where: { sku: { startsWith: "M9T-" } },
      select: { id: true },
    });
    if (staleM9Products.length > 0) {
      const ids = staleM9Products.map((p) => p.id);
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ids } } });
      await prisma.stockBalance.deleteMany({ where: { productId: { in: ids } } });
      await prisma.product.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.auditLog.deleteMany({
      where: {
        entityId: {
          in: [
            ...createdRoleIds,
            ...createdUserIds,
            ...createdPosSaleIds,
            ...createdCustomerOrderIds,
            ...createdDispatchIds,
          ],
        },
      },
    });
  });

  it("enforces CustomRole lifecycle: creation, permission toggle invalidates tokenVersion, and blocks deactivating role with assigned users", async () => {
    activeSessionState.identifier = "mega3ac";

    const createRes = await createCustomRoleRoute(
      new Request("http://localhost/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Test Shift Lead ${testRunTag}`,
          description: "Temporary M3 verification role",
          defaultRoute: "/dashboard",
          permissions: ["DASHBOARD_VIEW", "PRODUCT_VIEW", "POS_ACCESS", "POS_SELL"],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { role } = (await createRes.json()) as {
      role: { id: string; code: string; permissions: string[] };
    };
    createdRoleIds.push(role.id);
    expect(role.permissions).toContain("POS_SELL");

    const tempPasswordHash = await bcrypt.hash("TempPass@1234", 10);
    const tempEmail = `${testRunTag.toLowerCase()}@stockflow.demo`;
    const assignedUser = await prisma.user.create({
      data: {
        name: "M3 Assigned Tester",
        email: tempEmail,
        username: `${testRunTag.toLowerCase()}_user`,
        passwordHash: tempPasswordHash,
        role: "STOREKEEPER",
        customRoleId: role.id,
        isActive: true,
        mustChangePassword: true,
        tokenVersion: 0,
      },
    });
    createdUserIds.push(assignedUser.id);

    // Must-change-password user is blocked from normal authenticated routes
    activeSessionState.identifier = tempEmail;
    const blockedByPwdRes = await createPosSaleRoute(
      new Request("http://localhost/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          customerName: "Walk-in",
          paymentMethod: "CASH",
          items: [{ productId: testProductId, qty: 1 }],
        }),
      }),
    );
    expect(blockedByPwdRes.status).toBe(403);

    // Clear flag and verify Admin cannot deactivate role while user is assigned
    await prisma.user.update({
      where: { id: assignedUser.id },
      data: { mustChangePassword: false },
    });

    activeSessionState.identifier = "mega3ac";
    const deactivateBlockedRes = await updateCustomRoleRoute(
      new Request(`http://localhost/api/admin/roles/${role.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: role.id }) },
    );
    expect(deactivateBlockedRes.status).toBe(409);

    // Permission update increments assigned user's tokenVersion
    const permUpdateRes = await updateCustomRoleRoute(
      new Request(`http://localhost/api/admin/roles/${role.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions: ["DASHBOARD_VIEW", "PRODUCT_VIEW"] }),
      }),
      { params: Promise.resolve({ id: role.id }) },
    );
    expect(permUpdateRes.status).toBe(200);

    const refreshedUser = await prisma.user.findUniqueOrThrow({
      where: { id: assignedUser.id },
      select: { tokenVersion: true },
    });
    expect(refreshedUser.tokenVersion).toBe(1);
  });

  it("allows BILLING_CASHIER POS sale via POS_SALE_OUT ledger and rejects overselling beyond available stock", async () => {
    activeSessionState.identifier = "cashier1";

    const saleRes = await createPosSaleRoute(
      new Request("http://localhost/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          customerName: "M3 Retail Walk-in",
          paymentMethod: "UPI",
          idempotencyKey: `POS-KEY-${testRunTag}`,
          items: [{ productId: testProductId, qty: 3 }],
        }),
      }),
    );
    expect(saleRes.status).toBe(201);
    const { sale } = (await saleRes.json()) as {
      sale: { id: string; saleNumber: string; totalAmount: string | number };
    };
    createdPosSaleIds.push(sale.id);
    expect(Number(sale.totalAmount)).toBe(360);

    // Verify ledger balance is now 7 and POS_SALE_OUT exists
    const balanceAfterSale = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    expect(balanceAfterSale.quantityOnHand).toBe(7);

    const posMovement = await prisma.stockMovement.findFirst({
      where: { referenceDocId: sale.id, type: "POS_SALE_OUT" },
    });
    expect(posMovement?.quantityDelta).toBe(-3);

    // Oversell attempt (requesting 8 when only 7 available) must fail and leave balance 7
    const oversellRes = await createPosSaleRoute(
      new Request("http://localhost/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          customerName: "Oversell Attempt",
          paymentMethod: "CASH",
          items: [{ productId: testProductId, qty: 8 }],
        }),
      }),
    );
    expect(oversellRes.status).toBe(409);

    const balanceAfterFail = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    expect(balanceAfterFail.quantityOnHand).toBe(7);

    // M6: Tax-inclusive POS Sale + partial POS Return restoration + over-return guard
    const taxedSaleRes = await createPosSaleRoute(
      new Request("http://localhost/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          customerName: "M6 Taxed Retail Client",
          paymentMethod: "CARD",
          taxRate: 18,
          idempotencyKey: `POS-TAX-${testRunTag}`,
          items: [{ productId: testProductId, qty: 2 }],
        }),
      }),
    );
    expect(taxedSaleRes.status).toBe(201);
    const { sale: taxedSale } = (await taxedSaleRes.json()) as {
      sale: {
        id: string;
        subtotalAmount: string | number;
        taxAmount: string | number;
        totalAmount: string | number;
        items: Array<{ id: string }>;
      };
    };
    createdPosSaleIds.push(taxedSale.id);
    expect(Number(taxedSale.subtotalAmount)).toBe(240);
    expect(Number(taxedSale.taxAmount)).toBe(43.2);
    expect(Number(taxedSale.totalAmount)).toBe(283.2);

    const taxedSaleItemId = taxedSale.items[0]!.id;
    const returnRes = await createPosReturnRoute(
      new Request("http://localhost/api/pos/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          posSaleId: taxedSale.id,
          reason: "Customer returned 1 defective retail unit",
          idempotencyKey: `PRET-${testRunTag}`,
          items: [{ posSaleItemId: taxedSaleItemId, returnQty: 1 }],
        }),
      }),
    );
    expect(returnRes.status).toBe(201);
    const { posReturn } = (await returnRes.json()) as {
      posReturn: { id: string; refundAmount: string | number };
    };
    createdPosReturnIds.push(posReturn.id);
    expect(Number(posReturn.refundAmount)).toBe(141.6);

    // Over-return attempt (requesting 2 when only 1 of 2 remains) must fail with 409
    const overReturnRes = await createPosReturnRoute(
      new Request("http://localhost/api/pos/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          posSaleId: taxedSale.id,
          reason: "Invalid excess return request",
          items: [{ posSaleItemId: taxedSaleItemId, returnQty: 2 }],
        }),
      }),
    );
    expect(overReturnRes.status).toBe(409);

    const balanceAfterPosReturn = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    expect(balanceAfterPosReturn.quantityOnHand).toBe(6); // 7 - 2 + 1
  });

  it("isolates B2B_CUSTOMER orders, forbids self-approval, and fulfills approved orders via CUSTOMER_ORDER_OUT ledger", async () => {
    activeSessionState.identifier = "client1";

    const createOrderRes = await createCustomerOrderRoute(
      new Request("http://localhost/api/customer/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          shippingAddress: "Plot 12, SIDCUL Industrial Area, Haldwani",
          notes: "M3 B2B isolation verification order",
          idempotencyKey: `ORD-KEY-${testRunTag}`,
          items: [{ productId: testProductId, qty: 2 }],
        }),
      }),
    );
    expect(createOrderRes.status).toBe(201);
    const { order } = (await createOrderRes.json()) as {
      order: { id: string; customerId: string; status: string };
    };
    createdCustomerOrderIds.push(order.id);
    expect(order.status).toBe("PENDING_APPROVAL");

    // Self-approval attempt as B2B customer must be forbidden (403)
    const selfApproveRes = await resolveCustomerOrderRoute(
      new Request(`http://localhost/api/customer/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "APPROVE_FULFILL" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(selfApproveRes.status).toBe(403);

    // Another customer account cannot see client1's order
    const tempEmail2 = `${testRunTag.toLowerCase()}-c2@stockflow.demo`;
    const otherCustomer = await prisma.user.create({
      data: {
        name: "M3 Second B2B Client",
        email: tempEmail2,
        username: `${testRunTag.toLowerCase()}_c2`,
        passwordHash: await bcrypt.hash("ClientPass@123", 10),
        role: "B2B_CUSTOMER",
        isActive: true,
      },
    });
    createdUserIds.push(otherCustomer.id);

    activeSessionState.identifier = tempEmail2;
    const isolatedListRes = await getCustomerOrdersRoute();
    expect(isolatedListRes.status).toBe(200);
    const isolatedBody = (await isolatedListRes.json()) as { orders: Array<{ id: string }> };
    expect(isolatedBody.orders.some((o) => o.id === order.id)).toBe(false);

    // Inventory Manager approves & fulfills B2B order
    activeSessionState.identifier = "manager1";
    const approveRes = await resolveCustomerOrderRoute(
      new Request(`http://localhost/api/customer/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "APPROVE_FULFILL" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(approveRes.status).toBe(200);

    const balanceAfterOrder = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    expect(balanceAfterOrder.quantityOnHand).toBe(4); // 6 - 2

    // M7: Manager marks fulfilled B2B invoice as PAID
    const markPaidRes = await resolveCustomerOrderRoute(
      new Request(`http://localhost/api/customer/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "MARK_PAID" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(markPaidRes.status).toBe(200);
    const { order: paidOrder } = (await markPaidRes.json()) as {
      order: { paymentStatus: string };
    };
    expect(paidOrder.paymentStatus).toBe("PAID");

    // M7: Owner can self-cancel a PENDING_APPROVAL order, while other customers are blocked (403)
    activeSessionState.identifier = "client1";
    const cancellableRes = await createCustomerOrderRoute(
      new Request("http://localhost/api/customer/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: whMainId,
          notes: "M7 self-cancellation verification order",
          idempotencyKey: `ORD-CANC-${testRunTag}`,
          items: [{ productId: testProductId, qty: 1 }],
        }),
      }),
    );
    expect(cancellableRes.status).toBe(201);
    const { order: pendingToCancel } = (await cancellableRes.json()) as {
      order: { id: string };
    };
    createdCustomerOrderIds.push(pendingToCancel.id);

    activeSessionState.identifier = tempEmail2;
    const crossCancelRes = await cancelCustomerOrderRoute(
      new Request(`http://localhost/api/customer/orders/${pendingToCancel.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: pendingToCancel.id }) },
    );
    expect(crossCancelRes.status).toBe(403);

    activeSessionState.identifier = "client1";
    const ownerCancelRes = await cancelCustomerOrderRoute(
      new Request(`http://localhost/api/customer/orders/${pendingToCancel.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: pendingToCancel.id }) },
    );
    expect(ownerCancelRes.status).toBe(200);
    const { order: cancelledOrder } = (await ownerCancelRes.json()) as {
      order: { status: string };
    };
    expect(cancelledOrder.status).toBe("CANCELLED");
  });

  it("isolates SUPPLIER dispatches to linked vendor POs and never alters StockBalance without internal GRN", async () => {
    const admin = await findDemoUserOrThrow("ADMIN");
    const vendorUser = await findDemoUserOrThrow("SUPPLIER");
    const boundSupplierId = vendorUser.supplierId ?? supplierId;

    const whForStore = await prisma.warehouse.findUniqueOrThrow({
      where: { id: whMainId },
      select: { storeId: true },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        storeId: whForStore.storeId,
        poNumber: generateDocumentNumber("PO"),
        supplierId: boundSupplierId,
        warehouseId: whMainId,
        status: "APPROVED",
        totalAmount: 500,
        createdById: admin.id,
        approvedById: admin.id,
        items: {
          create: {
            productId: testProductId,
            orderedQty: 10,
            unitCost: 50,
          },
        },
      },
      include: { items: true },
    });
    createdPoIds.push(po.id);

    // Create another supplier's PO if a second supplier exists to test cross-vendor denial
    let unownedPoId: string | null = null;
    if (otherSupplierId !== boundSupplierId) {
      const unownedPo = await prisma.purchaseOrder.create({
        data: {
          storeId: whForStore.storeId,
          poNumber: generateDocumentNumber("PO"),
          supplierId: otherSupplierId,
          warehouseId: whMainId,
          status: "APPROVED",
          totalAmount: 200,
          createdById: admin.id,
          approvedById: admin.id,
        },
      });
      createdPoIds.push(unownedPo.id);
      unownedPoId = unownedPo.id;
    }

    const stockBeforeDispatch = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    const movementCountBefore = await prisma.stockMovement.count({
      where: { productId: testProductId },
    });

    activeSessionState.identifier = "vendor1";
    const dispatchRes = await createSupplierDispatchRoute(
      new Request("http://localhost/api/supplier/dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poId: po.id,
          carrier: "BlueDart Express",
          trackingRef: `TRK-${testRunTag}`,
          dispatchQtyInfo: "10 PCS sealed carton",
          idempotencyKey: `DSP-${randomUUID()}`,
        }),
      }),
    );
    expect(dispatchRes.status).toBe(201);
    const { dispatch } = (await dispatchRes.json()) as { dispatch: { id: string } };
    createdDispatchIds.push(dispatch.id);

    // Zero stock or ledger side effects from external vendor dispatch
    const stockAfterDispatch = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: testProductId, warehouseId: whMainId } },
    });
    const movementCountAfter = await prisma.stockMovement.count({
      where: { productId: testProductId },
    });
    expect(stockAfterDispatch.quantityOnHand).toBe(stockBeforeDispatch.quantityOnHand);
    expect(movementCountAfter).toBe(movementCountBefore);

    if (unownedPoId) {
      const forbiddenDispatchRes = await createSupplierDispatchRoute(
        new Request("http://localhost/api/supplier/dispatches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            poId: unownedPoId,
            carrier: "Unauthorized Carrier",
            trackingRef: `TRK-UNAUTH-${testRunTag}`,
            dispatchQtyInfo: "10 PCS",
          }),
        }),
      );
      expect(forbiddenDispatchRes.status).toBe(403);
    }

    const vendorListRes = await getSupplierDispatchesRoute();
    expect(vendorListRes.status).toBe(200);

    // M7: Confirming internal GRN against PO reconciles open SupplierDispatch to RECEIVED_BY_WAREHOUSE
    const skUser = await findDemoUserOrThrow("STOREKEEPER");
    const grn = await createGoodsReceiptOp(
      { id: skUser.id, role: skUser.role },
      {
        poId: po.id,
        idempotencyKey: `GRN-DSP-${testRunTag}`,
        notes: "Verified vendor delivery at receiving dock",
        items: [
          {
            poItemId: po.items[0]!.id,
            receivedQty: 4,
            acceptedQty: 4,
            damagedQty: 0,
            rejectedQty: 0,
            excessQty: 0,
          },
        ],
      },
    );
    createdGrnIds.push(grn.id);

    const syncedDispatch = await prisma.supplierDispatch.findUniqueOrThrow({
      where: { id: dispatch.id },
      select: { status: true },
    });
    expect(syncedDispatch.status).toBe("RECEIVED_BY_WAREHOUSE");
  });

  it("verifies TQM_AUDITOR holds zero write permissions across all catalog mutations", async () => {
    const auditor = await findDemoUserOrThrow("TQM_AUDITOR");
    const effective = await resolveEffectiveAccess(auditor);
    const writeKeywords = ["CREATE", "EDIT", "DELETE", "MANAGE", "APPROVE", "SELL", "RECEIVE", "TRANSFER"];

    const grantedWritePerms = effective.permissions.filter((perm) =>
      writeKeywords.some((kw) => perm.includes(kw)),
    );
    expect(grantedWritePerms).toEqual([]);

    // Confirm catalog mutation permissions are strictly false for auditor1
    for (const perm of ALL_PERMISSION_VALUES) {
      if (writeKeywords.some((kw) => perm.includes(kw))) {
        expect(hasPermission(auditor.role, perm, effective.permissions)).toBe(false);
      }
    }
  });
});
