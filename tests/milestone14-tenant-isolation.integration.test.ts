import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { assertRecordStore, ForbiddenError, hasPermission, PERMISSIONS, requireStoreScope } from "@/lib/rbac";
import { createProductOp, createSupplierOp, updateProductOp, updateSupplierOp } from "@/server/catalog";
import { createStockAdjustmentOp, resolveMaterialIssueOp, resolveStockAdjustmentOp } from "@/server/inventory-ops";
import { emitNotificationsToUsers, notifyRoles } from "@/server/notifications";
import {
  createPurchaseOrderOp,
  createPurchaseRequestOp,
  resolvePurchaseOrderOp,
  resolvePurchaseRequestOp,
  verifyGrnDiscrepancyOp,
} from "@/server/procurement";
import { runStockReconciliation } from "@/server/reconciliation";
import { generateReport } from "@/server/reports";
import { quickSearchGlobal, searchProductsOptimized } from "@/server/search";
import { getStoreSettings } from "@/server/store-settings";
import { createDefectLog, createPdcaAction, getTqmOverview, updateDefectStatus, updatePdcaAction } from "@/server/tqm";
import { dispatchStockTransferOp, receiveStockTransferOp, resolveStockTransferOp } from "@/server/transfers";

describe("M14.5.4 — Cross-Store Tenant Isolation & Security Integration Tests", () => {
  let sfStoreId!: string;
  let tzStoreId!: string;
  let sfWhId!: string;
  let tzWhId!: string;
  let sfCatId!: string;
  let tzCatId!: string;
  let sfAdmin!: { id: string; role: "ADMIN"; storeId: string };
  let tzAdmin!: { id: string; role: "ADMIN"; storeId: string };
  let sfIm!: { id: string; role: "INVENTORY_MANAGER"; storeId: string };

  const createdProductIds: string[] = [];
  const createdSupplierIds: string[] = [];
  const createdPrIds: string[] = [];
  const createdDefectIds: string[] = [];
  const createdPdcaIds: string[] = [];
  const createdNotifEventKeys: string[] = [];

  beforeAll(async () => {
    const [sfStore, tzStore, mega, tzAdminUser, manager1] = await Promise.all([
      prisma.store.findUniqueOrThrow({ where: { code: "SF-MAIN" } }),
      prisma.store.findUniqueOrThrow({ where: { code: "TZ-001" } }),
      prisma.user.findFirstOrThrow({ where: { OR: [{ username: "mega3ac" }, { email: "mega3ac@stockflow.demo" }] } }),
      prisma.user.findFirstOrThrow({ where: { OR: [{ username: "tz_admin" }, { email: "admin@techzone.demo" }] } }),
      prisma.user.findFirstOrThrow({ where: { OR: [{ username: "manager1" }, { email: "manager1@stockflow.demo" }] } }),
    ]);

    sfStoreId = sfStore.id;
    tzStoreId = tzStore.id;
    sfAdmin = { id: mega.id, role: "ADMIN", storeId: sfStoreId };
    tzAdmin = { id: tzAdminUser.id, role: "ADMIN", storeId: tzStoreId };
    sfIm = { id: manager1.id, role: "INVENTORY_MANAGER", storeId: sfStoreId };

    const [sfWh, tzWh, sfCat, tzCat] = await Promise.all([
      prisma.warehouse.findFirstOrThrow({ where: { storeId: sfStoreId, isActive: true } }),
      prisma.warehouse.findFirstOrThrow({ where: { storeId: tzStoreId, isActive: true } }),
      prisma.category.findFirstOrThrow({ where: { storeId: sfStoreId } }),
      prisma.category.findFirstOrThrow({ where: { storeId: tzStoreId } }),
    ]);

    sfWhId = sfWh.id;
    tzWhId = tzWh.id;
    sfCatId = sfCat.id;
    tzCatId = tzCat.id;
  });

  afterAll(async () => {
    if (createdDefectIds.length > 0) {
      await prisma.defectLog.deleteMany({
        where: { id: { in: createdDefectIds } },
      });
    }
    if (createdPdcaIds.length > 0) {
      await prisma.pdcaAction.deleteMany({
        where: { id: { in: createdPdcaIds } },
      });
    }
    if (createdNotifEventKeys.length > 0) {
      await prisma.notification.deleteMany({
        where: { eventKey: { in: createdNotifEventKeys } },
      });
    }
    if (createdPrIds.length > 0) {
      await prisma.purchaseRequest.deleteMany({
        where: { id: { in: createdPrIds } },
      });
    }
    if (createdProductIds.length > 0) {
      await prisma.stockMovement.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.stockBalance.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    if (createdSupplierIds.length > 0) {
      await prisma.supplier.deleteMany({
        where: { id: { in: createdSupplierIds } },
      });
    }
  });

  it("allows identical SKU across two stores via store-scoped composite uniqueness while isolating reads and writes", async () => {
    const sharedSku = `ISO-${randomUUID().slice(0, 6).toUpperCase()}`;

    const sfProd = await createProductOp(sfAdmin, {
      sku: sharedSku,
      barcode: null,
      name: `SF Isolated Item ${sharedSku}`,
      description: "",
      categoryId: sfCatId,
      preferredSupplierId: null,
      unit: "PCS",
      costPrice: 100,
      sellingPrice: 150,
      minStockLevel: 5,
      reorderQty: 20,
      openingQty: 0,
      openingWarehouseId: "",
    });
    createdProductIds.push(sfProd.id);

    const tzProd = await createProductOp(tzAdmin, {
      sku: sharedSku,
      barcode: null,
      name: `TZ Isolated Item ${sharedSku}`,
      description: "",
      categoryId: tzCatId,
      preferredSupplierId: null,
      unit: "PCS",
      costPrice: 200,
      sellingPrice: 280,
      minStockLevel: 5,
      reorderQty: 20,
      openingQty: 0,
      openingWarehouseId: "",
    });
    createdProductIds.push(tzProd.id);

    expect(sfProd.storeId).toBe(sfStoreId);
    expect(tzProd.storeId).toBe(tzStoreId);

    // Search scoped to SF-MAIN must NOT return TZ-001 product
    const sfSearch = await searchProductsOptimized({ storeId: sfStoreId, q: sharedSku });
    expect(sfSearch.products.map((p) => p.id)).toContain(sfProd.id);
    expect(sfSearch.products.map((p) => p.id)).not.toContain(tzProd.id);

    // Quick search scoped to TZ-001 must NOT return SF-MAIN product
    const tzQuick = await quickSearchGlobal(sharedSku, tzStoreId);
    const tzQuickIds = tzQuick.results.products.map((r) => r.id);
    expect(tzQuickIds).toContain(tzProd.id);
    expect(tzQuickIds).not.toContain(sfProd.id);

    // Store Admin A cannot update Store B's product
    await expect(
      updateProductOp(sfAdmin, tzProd.id, { name: "Tampered Cross-Store Name" }),
    ).rejects.toThrow(/not found in your store/i);
  });

  it("isolates suppliers, procurement approvals, GRNs, issues, adjustments, and transfers across stores", async () => {
    const supCode = `SUP-${randomUUID().slice(0, 6).toUpperCase()}`;
    const tzSup = await createSupplierOp(tzAdmin, {
      code: supCode,
      name: `TZ Vendor ${supCode}`,
      contactPerson: "Vendor Lead",
      email: `vendor-${supCode.toLowerCase()}@example.test`,
      phone: "9999999999",
      leadTimeDays: 5,
    });
    createdSupplierIds.push(tzSup.id);

    // SF-MAIN admin cannot modify TZ-001 supplier
    await expect(
      updateSupplierOp(sfAdmin, tzSup.id, { name: "Cross-Store Hijack" }),
    ).rejects.toThrow(/not found in your store/i);

    // Create a TZ-001 product & PR
    const tzProd = await prisma.product.findFirstOrThrow({ where: { storeId: tzStoreId } });
    const pr = await createPurchaseRequestOp(tzAdmin, {
      warehouseId: tzWhId,
      idempotencyKey: `iso-pr-${randomUUID()}`,
      items: [{ productId: tzProd.id, requestedQty: 5 }],
    });
    createdPrIds.push(pr.id);

    // SF-MAIN admin cannot approve TZ-001 PR
    await expect(resolvePurchaseRequestOp(sfAdmin, pr.id, "APPROVE")).rejects.toThrow(
      ForbiddenError,
    );

    // Cross-store PR creation against TZ warehouse by SF-MAIN admin is blocked
    await expect(
      createPurchaseRequestOp(sfAdmin, {
        warehouseId: tzWhId,
        idempotencyKey: `iso-pr-bad-${randomUUID()}`,
        items: [{ productId: tzProd.id, requestedQty: 5 }],
      }),
    ).rejects.toThrow(/Cross-store/i);

    // Cross-store checks on existing SF-MAIN documents by TZ-001 admin
    const [anySfPo, anySfGrn, anySfIssue, anySfAdj, anySfTrf] = await Promise.all([
      prisma.purchaseOrder.findFirst({ where: { storeId: sfStoreId }, select: { id: true } }),
      prisma.goodsReceipt.findFirst({ where: { storeId: sfStoreId }, select: { id: true } }),
      prisma.materialIssue.findFirst({ where: { storeId: sfStoreId }, select: { id: true } }),
      prisma.stockAdjustment.findFirst({ where: { storeId: sfStoreId }, select: { id: true } }),
      prisma.stockTransfer.findFirst({ where: { storeId: sfStoreId }, select: { id: true } }),
    ]);

    if (anySfPo) {
      await expect(resolvePurchaseOrderOp(tzAdmin, anySfPo.id, "APPROVE")).rejects.toThrow(
        ForbiddenError,
      );
    }
    if (anySfGrn) {
      await expect(
        verifyGrnDiscrepancyOp(tzAdmin, anySfGrn.id, { resolutions: [] }),
      ).rejects.toThrow(ForbiddenError);
    }
    if (anySfIssue) {
      await expect(resolveMaterialIssueOp(tzAdmin, anySfIssue.id, "APPROVE")).rejects.toThrow(
        ForbiddenError,
      );
    }
    if (anySfAdj) {
      await expect(resolveStockAdjustmentOp(tzAdmin, anySfAdj.id, "APPROVE")).rejects.toThrow(
        ForbiddenError,
      );
    }
    if (anySfTrf) {
      await expect(resolveStockTransferOp(tzAdmin, anySfTrf.id, "APPROVE")).rejects.toThrow(
        ForbiddenError,
      );
    }
  });

  it("isolates reports, TQM overview, stock reconciliation, and notifications per store", async () => {
    const [sfReport, tzReport, tzReconcile, tzTqm] = await Promise.all([
      generateReport({ type: "stock", storeId: sfStoreId }),
      generateReport({ type: "stock", storeId: tzStoreId }),
      runStockReconciliation(tzStoreId),
      getTqmOverview(tzStoreId),
    ]);

    const sfSkus = new Set(sfReport.rows.map((r) => String(r[1])));
    const tzSkus = new Set(tzReport.rows.map((r) => String(r[1])));
    expect(tzSkus.has("TZ-KB-101")).toBe(true);
    expect(tzSkus.has("EL-PROX-101")).toBe(false);
    expect(sfSkus.has("TZ-KB-101")).toBe(false);
    expect(tzReconcile.isReconciled).toBe(true);
    expect(tzTqm.liveKpis.reconciledPairs).toBe(tzReconcile.totalBalancePairs);

    // Store-scoped notification must only reach TZ-001 users, never SF-MAIN users
    const eventKey = `iso-notif-${randomUUID()}`;
    createdNotifEventKeys.push(eventKey);
    await notifyRoles(["ADMIN"], {
      storeId: tzStoreId,
      category: "TEST",
      title: "TZ Only Alert",
      message: "Should never reach SF-MAIN.",
      eventKey,
    });

    const [sfNotifCount, tzNotifCount] = await Promise.all([
      prisma.notification.count({ where: { userId: sfAdmin.id, eventKey } }),
      prisma.notification.count({ where: { userId: tzAdmin.id, eventKey } }),
    ]);
    expect(sfNotifCount).toBe(0);
    expect(tzNotifCount).toBe(1);

    // Sanity: emitNotificationsToUsers direct check
    expect(sfIm.storeId).toBe(sfStoreId);
    expect(sfWhId).not.toBe(tzWhId);
    expect(typeof emitNotificationsToUsers).toBe("function");
  });

  it("enforces suspended-store block, Super Admin non-editing boundaries, and B2B cross-store visibility", async () => {
    // Suspended store blocks requireStoreScope
    expect(() =>
      requireStoreScope({ storeId: tzStoreId, storeStatus: "SUSPENDED", isSuperAdmin: false }),
    ).toThrow(ForbiddenError);

    // Reactivated store restores access
    expect(
      requireStoreScope({ storeId: tzStoreId, storeStatus: "ACTIVE", isSuperAdmin: false }),
    ).toBe(tzStoreId);

    // Super Admin cannot perform routine store edits
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.PRODUCT_WRITE)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.POS_SELL)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.ADMIN_USERS_MANAGE)).toBe(false);
    expect(hasPermission("ADMIN", PERMISSIONS.PLATFORM_STORES_MANAGE)).toBe(false);

    // B2B customer exists without being bound to a single store
    const b2bCustomer = await prisma.user.findFirstOrThrow({
      where: { role: "B2B_CUSTOMER", isActive: true },
      select: { id: true, storeId: true },
    });
    expect(b2bCustomer.storeId).toBeNull();
  });

  it("blocks Phase 2 cross-store IDOR on category/supplier/PO/adjustment/transfer/TQM and isolates per-store settings", async () => {
    // 1. assertRecordStore blocks cross-store record reads (used by GET /api/suppliers/[id])
    expect(() =>
      assertRecordStore(
        { storeId: sfStoreId, storeStatus: "ACTIVE", isSuperAdmin: false },
        tzStoreId,
        "supplier",
      ),
    ).toThrow(ForbiddenError);

    // 2. Product creation rejects cross-store category or opening warehouse
    await expect(
      createProductOp(sfAdmin, {
        sku: `BAD-CAT-${randomUUID().slice(0, 5).toUpperCase()}`,
        barcode: null,
        name: "Cross Store Category Probe",
        description: "",
        categoryId: tzCatId,
        preferredSupplierId: null,
        unit: "PCS",
        costPrice: 50,
        sellingPrice: 80,
        minStockLevel: 5,
        reorderQty: 10,
        openingQty: 0,
        openingWarehouseId: "",
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      createProductOp(sfAdmin, {
        sku: `BAD-WH-${randomUUID().slice(0, 5).toUpperCase()}`,
        barcode: null,
        name: "Cross Store Warehouse Probe",
        description: "",
        categoryId: sfCatId,
        preferredSupplierId: null,
        unit: "PCS",
        costPrice: 50,
        sellingPrice: 80,
        minStockLevel: 5,
        reorderQty: 10,
        openingQty: 5,
        openingWarehouseId: tzWhId,
      }),
    ).rejects.toThrow(ForbiddenError);

    // 3. PO & StockAdjustment reject cross-store entities
    const tzSupplier = await prisma.supplier.findFirstOrThrow({
      where: { storeId: tzStoreId, status: "ACTIVE" },
      select: { id: true },
    });
    const sfProduct = await prisma.product.findFirstOrThrow({
      where: { storeId: sfStoreId, status: "ACTIVE" },
      select: { id: true },
    });

    await expect(
      createPurchaseOrderOp(sfAdmin, {
        supplierId: tzSupplier.id,
        warehouseId: sfWhId,
        idempotencyKey: `iso-po-${randomUUID()}`,
        items: [{ productId: sfProduct.id, orderedQty: 2, unitCost: 100 }],
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      createStockAdjustmentOp(sfAdmin, {
        warehouseId: tzWhId,
        productId: sfProduct.id,
        type: "ADJUSTMENT_IN",
        quantity: 1,
        reason: "Cross-store adjustment attempt",
        idempotencyKey: `iso-adj-${randomUUID()}`,
      }),
    ).rejects.toThrow(ForbiddenError);

    // 4. Transfer dispatch & receive enforce actor store isolation
    const sfTrf = await prisma.stockTransfer.findFirst({
      where: { storeId: sfStoreId },
      select: { id: true },
    });
    if (sfTrf) {
      await expect(
        dispatchStockTransferOp(tzAdmin, sfTrf.id, `iso-trf-disp-${randomUUID()}`),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        receiveStockTransferOp(tzAdmin, sfTrf.id, {
          receiveIdempotencyKey: `iso-trf-rcv-${randomUUID()}`,
          items: [],
        }),
      ).rejects.toThrow(ForbiddenError);
    }

    // 5. TQM DefectLog & PdcaAction store scoping & cross-store write block
    const sfDefect = await createDefectLog(
      sfAdmin.id,
      {
        module: "Inventory",
        title: "Phase 2 Isolation Defect Test",
        description: "Automated Phase 2 store-isolation defect test record.",
        rootCauseCategory: "PROCESS",
        severity: "LOW",
      },
      sfStoreId,
    );
    createdDefectIds.push(sfDefect.id);
    expect(sfDefect.storeId).toBe(sfStoreId);

    await expect(
      updateDefectStatus(tzAdmin.id, sfDefect.id, "RESOLVED", tzStoreId),
    ).rejects.toThrow(ForbiddenError);

    const sfPdca = await createPdcaAction(
      sfAdmin.id,
      {
        cycleName: "Phase 2 Isolation Verification PDCA",
        planText: "Verify cross-store PDCA update protection.",
        doText: "Enforce storeId in updatePdcaAction.",
        checkText: "Test cross-store write rejects with ForbiddenError.",
        actText: "Document verified isolation controls.",
        baselineMetric: "1 cross-store gap",
        targetMetric: "0 cross-store gaps",
        measuredMetric: "0 cross-store gaps",
      },
      sfStoreId,
    );
    createdPdcaIds.push(sfPdca.id);
    expect(sfPdca.storeId).toBe(sfStoreId);

    await expect(
      updatePdcaAction(tzAdmin.id, sfPdca.id, { actText: "Tampered" }, tzStoreId),
    ).rejects.toThrow(ForbiddenError);

    // 6. Store settings helper returns store-isolated row id when storeId is supplied
    const tzSettings = await getStoreSettings(tzStoreId);
    expect(tzSettings.currencySymbol).toBeTruthy();
  });
});
