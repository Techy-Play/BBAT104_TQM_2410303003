import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, SelfApprovalError } from "@/lib/rbac";
import {
  recordInvoicePaymentOp,
  recordSupplierInvoiceOp,
  resolveSupplierInvoiceOp,
} from "@/server/ap-invoices";
import { createProductOp } from "@/server/catalog";
import {
  createGoodsReceiptOp,
  createPurchaseOrderOp,
  resolvePurchaseOrderOp,
} from "@/server/procurement";
import { DomainConflictError, DuplicateIdempotencyError } from "@/server/stock-engine";

describe("M5 — Supplier Invoice 3-Way Matching & AP Integration", () => {
  let sfStoreId!: string;
  let tzStoreId!: string;
  let sfWhId!: string;
  let sfCatId!: string;
  let sfSupId!: string;
  let testProdId!: string;
  let sfAdmin!: { id: string; role: "ADMIN"; storeId: string };
  let sfPm!: { id: string; role: "PURCHASE_MANAGER"; storeId: string };
  let sfSk!: { id: string; role: "STOREKEEPER"; storeId: string };
  let tzAdmin!: { id: string; role: "ADMIN"; storeId: string };

  const createdPoIds: string[] = [];

  beforeAll(async () => {
    const [sfStore, tzStore, mega, pm, sk, tz] = await Promise.all([
      prisma.store.findUniqueOrThrow({ where: { code: "SF-MAIN" } }),
      prisma.store.findUniqueOrThrow({ where: { code: "TZ-001" } }),
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "mega3ac" }, { email: "mega3ac@stockflow.demo" }] },
      }),
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "purchase" }, { email: "purchase@stockflow.demo" }] },
      }),
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "storekeeper" }, { email: "storekeeper@stockflow.demo" }] },
      }),
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "tz_admin" }, { email: "admin@techzone.demo" }] },
      }),
    ]);

    sfStoreId = sfStore.id;
    tzStoreId = tzStore.id;
    sfAdmin = { id: mega.id, role: "ADMIN", storeId: sfStoreId };
    sfPm = { id: pm.id, role: "PURCHASE_MANAGER", storeId: sfStoreId };
    sfSk = { id: sk.id, role: "STOREKEEPER", storeId: sfStoreId };
    tzAdmin = { id: tz.id, role: "ADMIN", storeId: tzStoreId };

    const [wh, cat, sup] = await Promise.all([
      prisma.warehouse.findFirstOrThrow({ where: { storeId: sfStoreId, isActive: true } }),
      prisma.category.findFirstOrThrow({ where: { storeId: sfStoreId } }),
      prisma.supplier.findFirstOrThrow({ where: { storeId: sfStoreId, status: "ACTIVE" } }),
    ]);

    sfWhId = wh.id;
    sfCatId = cat.id;
    sfSupId = sup.id;

    const prod = await createProductOp(sfAdmin, {
      sku: `AP3W-${randomUUID().slice(0, 6).toUpperCase()}`,
      barcode: null,
      name: "M5 3-Way Match Test Item",
      description: "Temporary M5 test SKU",
      categoryId: sfCatId,
      preferredSupplierId: sfSupId,
      unit: "PCS",
      costPrice: 100,
      sellingPrice: 150,
      minStockLevel: 5,
      reorderQty: 20,
      openingQty: 0,
      openingWarehouseId: "",
    });
    testProdId = prod.id;
  });

  afterAll(async () => {
    if (createdPoIds.length > 0) {
      await prisma.supplierInvoice.deleteMany({ where: { poId: { in: createdPoIds } } });
      await prisma.goodsReceipt.deleteMany({ where: { poId: { in: createdPoIds } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: createdPoIds } } });
    }
    if (testProdId) {
      await prisma.stockMovement.deleteMany({ where: { productId: testProdId } });
      await prisma.stockBalance.deleteMany({ where: { productId: testProdId } });
      await prisma.product.deleteMany({ where: { id: testProdId } });
    }
  });

  it("enforces PO -> GRN -> Invoice 3-way matching, variance holds, no-self-approval, AP payment locks, and tenant isolation", async () => {
    const po = await createPurchaseOrderOp(sfPm, {
      supplierId: sfSupId,
      warehouseId: sfWhId,
      idempotencyKey: `m5-po-${randomUUID()}`,
      items: [{ productId: testProdId, orderedQty: 10, unitCost: 100 }],
    });
    createdPoIds.push(po.id);
    await resolvePurchaseOrderOp(sfAdmin, po.id, "APPROVE");

    const poItemId = po.items[0]!.id;

    // Receive partial GRN: 6 accepted of 10 ordered
    const grnRes = await createGoodsReceiptOp(sfSk, {
      poId: po.id,
      idempotencyKey: `m5-grn-${randomUUID()}`,
      items: [
        {
          poItemId,
          receivedQty: 6,
          acceptedQty: 6,
          damagedQty: 0,
          rejectedQty: 0,
          excessQty: 0,
        },
      ],
    });
    expect(grnRes.status).toBe("CONFIRMED");

    // Invoice 1: exact 6 units @ 100 -> auto MATCHED
    const inv1Key = `m5-inv1-${randomUUID()}`;
    const vendorInv1 = `VINV-M5-${randomUUID().slice(0, 6).toUpperCase()}`;
    const inv1 = await recordSupplierInvoiceOp(sfPm, {
      poId: po.id,
      grnId: grnRes.id,
      vendorInvoiceNumber: vendorInv1,
      invoiceDate: "2026-12-14",
      taxAmount: 50,
      idempotencyKey: inv1Key,
      items: [{ poItemId, invoicedQty: 6, unitCost: 100 }],
    });
    expect(inv1.matchStatus).toBe("MATCHED");
    expect(Number(inv1.subTotal)).toBe(600);
    expect(Number(inv1.totalAmount)).toBe(650);

    // Duplicate idempotencyKey blocked
    await expect(
      recordSupplierInvoiceOp(sfPm, {
        poId: po.id,
        vendorInvoiceNumber: `${vendorInv1}-DUP`,
        invoiceDate: "2026-12-14",
        taxAmount: 0,
        idempotencyKey: inv1Key,
        items: [{ poItemId, invoicedQty: 1, unitCost: 100 }],
      }),
    ).rejects.toThrow(DuplicateIdempotencyError);

    // Duplicate vendorInvoiceNumber blocked
    await expect(
      recordSupplierInvoiceOp(sfPm, {
        poId: po.id,
        vendorInvoiceNumber: vendorInv1,
        invoiceDate: "2026-12-14",
        taxAmount: 0,
        idempotencyKey: `m5-inv-dup-${randomUUID()}`,
        items: [{ poItemId, invoicedQty: 1, unitCost: 100 }],
      }),
    ).rejects.toThrow(DomainConflictError);

    // Partial + Final AP Payment on MATCHED invoice
    const partPay = await recordInvoicePaymentOp(sfAdmin, inv1.id, {
      paymentAmount: 300,
      paymentReference: "UTR-PART-001",
    });
    expect(partPay.paymentStatus).toBe("PARTIALLY_PAID");

    const fullPay = await recordInvoicePaymentOp(sfAdmin, inv1.id, {
      paymentAmount: 350,
      paymentReference: "UTR-FINAL-002",
    });
    expect(fullPay.paymentStatus).toBe("PAID");

    // Invoice 2: over-bills cumulative GRN (3 units + prior 6 = 9 > GRN 6) AND cost variance -> VARIANCE_HOLD
    const inv2 = await recordSupplierInvoiceOp(sfPm, {
      poId: po.id,
      vendorInvoiceNumber: `VINV-VAR-${randomUUID().slice(0, 6).toUpperCase()}`,
      invoiceDate: "2026-12-14",
      taxAmount: 0,
      idempotencyKey: `m5-inv2-${randomUUID()}`,
      items: [{ poItemId, invoicedQty: 3, unitCost: 120 }],
    });
    expect(inv2.matchStatus).toBe("VARIANCE_HOLD");

    // Payment blocked while VARIANCE_HOLD
    await expect(
      recordInvoicePaymentOp(sfAdmin, inv2.id, {
        paymentAmount: 100,
        paymentReference: "UTR-BLOCKED",
      }),
    ).rejects.toThrow(DomainConflictError);

    // Self-approval blocked
    await expect(
      resolveSupplierInvoiceOp(sfPm, inv2.id, {
        decision: "APPROVE",
        reason: "Self approving variance",
      }),
    ).rejects.toThrow(SelfApprovalError);

    // Cross-store Admin blocked
    await expect(
      resolveSupplierInvoiceOp(tzAdmin, inv2.id, {
        decision: "APPROVE",
        reason: "Cross-store attempt",
      }),
    ).rejects.toThrow(ForbiddenError);

    // SF-MAIN Admin approves variance -> payment unlocked
    const resolved = await resolveSupplierInvoiceOp(sfAdmin, inv2.id, {
      decision: "APPROVE",
      reason: "Approved vendor freight price difference after management check.",
    });
    expect(resolved.matchStatus).toBe("APPROVED_WITH_VARIANCE");

    const paidVar = await recordInvoicePaymentOp(sfAdmin, inv2.id, {
      paymentAmount: 360,
      paymentReference: "UTR-VAR-OK",
    });
    expect(paidVar.paymentStatus).toBe("PAID");
  });
});
