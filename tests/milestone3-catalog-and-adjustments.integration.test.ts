import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, SelfApprovalError } from "@/lib/rbac";
import {
  createProductOp,
  createSupplierOp,
  FORBIDDEN_PRODUCT_EDIT_KEYS,
  updateProductOp,
  updateSupplierOp,
} from "@/server/catalog";
import {
  createMaterialIssueOp,
  createStockAdjustmentOp,
  resolveStockAdjustmentOp,
} from "@/server/inventory-ops";
import { DomainConflictError, InactiveEntityError } from "@/server/stock-engine";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Milestone 3 Phase 3C/3D — Catalog, Inactive Guards & Threshold Adjustments", () => {
  const createdProductIds: string[] = [];
  const createdSupplierIds: string[] = [];
  const createdAdjIds: string[] = [];

  let adminUser!: { id: string; role: "ADMIN" };
  let imUser!: { id: string; role: "INVENTORY_MANAGER" };
  let skUser!: { id: string; role: "STOREKEEPER" };
  let categoryId!: string;
  let whMainId!: string;

  beforeAll(async () => {
    const [admin, im, sk, cat, wh] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@stockflow.demo" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "inventory@stockflow.demo" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "storekeeper@stockflow.demo" } }),
      prisma.category.findFirstOrThrow(),
      prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-MAIN" } }),
    ]);

    adminUser = { id: admin.id, role: "ADMIN" };
    imUser = { id: im.id, role: "INVENTORY_MANAGER" };
    skUser = { id: sk.id, role: "STOREKEEPER" };
    categoryId = cat.id;
    whMainId = wh.id;
  });

  afterAll(async () => {
    if (createdAdjIds.length > 0) {
      await prisma.stockAdjustment.deleteMany({ where: { id: { in: createdAdjIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { entityId: { in: createdProductIds } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.stockBalance.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    if (createdSupplierIds.length > 0) {
      await prisma.supplier.deleteMany({ where: { id: { in: createdSupplierIds } } });
    }
    await prisma.$disconnect();
  });

  it("creates product with optional OPENING_STOCK movement, prevents duplicate SKU, and enforces edit lock keys", async () => {
    const sku = `M3C-${randomUUID().slice(0, 6).toUpperCase()}`;
    const barcode = `899${Date.now().toString().slice(-9)}`;

    const created = await createProductOp(imUser, {
      sku,
      barcode,
      name: `Catalog Test ${sku}`,
      categoryId,
      unit: "PCS",
      costPrice: 250,
      sellingPrice: 350,
      minStockLevel: 5,
      reorderQty: 20,
      openingWarehouseId: whMainId,
      openingQty: 40,
    });
    createdProductIds.push(created.id);

    const [bal, mov] = await Promise.all([
      prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: created.id, warehouseId: whMainId } },
      }),
      prisma.stockMovement.findFirstOrThrow({
        where: { productId: created.id, type: "OPENING_STOCK" },
      }),
    ]);

    expect(bal.quantityOnHand).toBe(40);
    expect(mov.previousStock).toBe(0);
    expect(mov.resultingStock).toBe(40);

    // Duplicate SKU rejected
    await expect(
      createProductOp(imUser, {
        sku,
        name: "Duplicate SKU",
        categoryId,
        unit: "PCS",
        costPrice: 100,
        sellingPrice: 150,
        minStockLevel: 5,
        reorderQty: 10,
        openingQty: 0,
      }),
    ).rejects.toThrow(DomainConflictError);

    expect(FORBIDDEN_PRODUCT_EDIT_KEYS).toContain("quantityOnHand");

    // Deactivate product -> history stays intact, new issue blocked
    const deactivated = await updateProductOp(imUser, created.id, { status: "INACTIVE" });
    expect(deactivated.status).toBe("INACTIVE");

    await expect(
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Ops",
        idempotencyKey: `deact-iss-${randomUUID()}`,
        items: [{ productId: created.id, issuedQty: 1 }],
      }),
    ).rejects.toThrow(InactiveEntityError);
  });

  it("blocks assigning an INACTIVE supplier while preserving deactivated historical supplier records", async () => {
    const supCode = `SUP-T-${randomUUID().slice(0, 5).toUpperCase()}`;
    const sup = await createSupplierOp(adminUser, {
      code: supCode,
      name: `Test Supplier ${supCode}`,
      contactPerson: "Test Rep",
      email: `${supCode.toLowerCase()}@supplier.demo`,
      phone: "+91-90000-00001",
      leadTimeDays: 4,
    });
    createdSupplierIds.push(sup.id);

    const inactiveSup = await updateSupplierOp(adminUser, sup.id, { status: "INACTIVE" });
    expect(inactiveSup.status).toBe("INACTIVE");

    const sku = `M3S-${randomUUID().slice(0, 6).toUpperCase()}`;
    await expect(
      createProductOp(imUser, {
        sku,
        name: "Should Fail Inactive Supplier",
        categoryId,
        preferredSupplierId: sup.id,
        unit: "PCS",
        costPrice: 100,
        sellingPrice: 120,
        minStockLevel: 5,
        reorderQty: 10,
        openingQty: 0,
      }),
    ).rejects.toThrow(InactiveEntityError);
  });

  it("enforces two-tier threshold adjustment approval, ADMIN mandatory rule, and universal no-self-approval", async () => {
    const sku = `M3A-${randomUUID().slice(0, 6).toUpperCase()}`;
    const prod = await createProductOp(imUser, {
      sku,
      name: `Adjustment Test ${sku}`,
      categoryId,
      unit: "PCS",
      costPrice: 1000, // 15 units = ₹15,000 (> ₹10,000 threshold!)
      sellingPrice: 1200,
      minStockLevel: 5,
      reorderQty: 20,
      openingWarehouseId: whMainId,
      openingQty: 50,
    });
    createdProductIds.push(prod.id);

    // 1. Normal adjustment (5 units * ₹1000 = ₹5,000 <= ₹10,000 and <= 25 units)
    const normalAdj = await createStockAdjustmentOp(skUser, {
      warehouseId: whMainId,
      productId: prod.id,
      type: "DAMAGED",
      quantity: 5,
      idempotencyKey: `norm-adj-${randomUUID()}`,
      reason: "5 units damaged during shelving",
    });
    createdAdjIds.push(normalAdj.id);
    expect(normalAdj.requiresAdminApproval).toBe(false);

    // Inventory Manager can approve normal adjustment
    const resolvedNormal = await resolveStockAdjustmentOp(imUser, normalAdj.id, "APPROVE");
    expect(resolvedNormal.status).toBe("APPROVED");

    // 2. High-value adjustment (15 units * ₹1000 = ₹15,000 > ₹10,000)
    const highAdj = await createStockAdjustmentOp(skUser, {
      warehouseId: whMainId,
      productId: prod.id,
      type: "LOST",
      quantity: 15,
      idempotencyKey: `high-adj-${randomUUID()}`,
      reason: "15 high-value units missing in audit",
    });
    createdAdjIds.push(highAdj.id);
    expect(highAdj.requiresAdminApproval).toBe(true);

    // Stock stays 45 while pending
    const balPending = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balPending.quantityOnHand).toBe(45);

    // Inventory Manager rejected with ForbiddenError
    await expect(
      resolveStockAdjustmentOp(imUser, highAdj.id, "APPROVE"),
    ).rejects.toThrow(ForbiddenError);

    // Admin approves high-value adjustment -> balance drops to 30
    const resolvedHigh = await resolveStockAdjustmentOp(adminUser, highAdj.id, "APPROVE");
    expect(resolvedHigh.status).toBe("APPROVED");

    const balAfter = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balAfter.quantityOnHand).toBe(30);

    // 3. Universal no-self-approval even for ADMIN
    const adminReq = await createStockAdjustmentOp(adminUser, {
      warehouseId: whMainId,
      productId: prod.id,
      type: "ADJUSTMENT_IN",
      quantity: 2,
      idempotencyKey: `admin-self-${randomUUID()}`,
      reason: "Admin cycle count find",
    });
    createdAdjIds.push(adminReq.id);

    await expect(
      resolveStockAdjustmentOp(adminUser, adminReq.id, "APPROVE"),
    ).rejects.toThrow(SelfApprovalError);

    // Rejected by IM -> balance stays 30
    const rejected = await resolveStockAdjustmentOp(imUser, adminReq.id, "REJECT", "Duplicate count");
    expect(rejected.status).toBe("REJECTED");

    const balFinal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balFinal.quantityOnHand).toBe(30);
  });
});
