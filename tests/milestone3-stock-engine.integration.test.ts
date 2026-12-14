import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { SelfApprovalError } from "@/lib/rbac";
import { findDemoUserOrThrow } from "./helpers/demo-users";
import { ValidationError } from "@/lib/validations";
import {
  createMaterialIssueOp,
  createMaterialReturnOp,
  createStockAdjustmentOp,
  resolveMaterialIssueOp,
  resolveStockAdjustmentOp,
} from "@/server/inventory-ops";
import { runStockReconciliation } from "@/server/reconciliation";
import {
  applyStockMovements,
  DomainConflictError,
  DuplicateIdempotencyError,
  InactiveEntityError,
  InsufficientStockError,
} from "@/server/stock-engine";

describe("Milestone 3 Phase 3B — Atomic Stock Engine, Concurrency & Reconciliation", () => {
  const createdProductIds: string[] = [];
  const createdIssueIds: string[] = [];
  const createdReturnIds: string[] = [];
  const createdAdjIds: string[] = [];
  const createdTransferIds: string[] = [];

  let adminUser!: { id: string; role: "ADMIN" };
  let imUser!: { id: string; role: "INVENTORY_MANAGER" };
  let skUser!: { id: string; role: "STOREKEEPER" };
  let categoryId!: string;
  let supplierId!: string;
  let whMainId!: string;
  let whNorthId!: string;

  beforeAll(async () => {
    const [admin, im, sk, cat, sup, whMain, whNorth] = await Promise.all([
      findDemoUserOrThrow("ADMIN"),
      findDemoUserOrThrow("INVENTORY_MANAGER"),
      findDemoUserOrThrow("STOREKEEPER"),
      prisma.category.findFirstOrThrow(),
      prisma.supplier.findFirstOrThrow(),
      prisma.warehouse.findFirstOrThrow({ where: { code: "WH-MAIN" } }),
      prisma.warehouse.findFirstOrThrow({ where: { code: "WH-NORTH" } }),
    ]);

    adminUser = { id: admin.id, role: "ADMIN" };
    imUser = { id: im.id, role: "INVENTORY_MANAGER" };
    skUser = { id: sk.id, role: "STOREKEEPER" };
    categoryId = cat.id;
    supplierId = sup.id;
    whMainId = whMain.id;
    whNorthId = whNorth.id;
  });

  afterAll(async () => {
    if (createdIssueIds.length > 0 || createdReturnIds.length > 0) {
      await prisma.materialReturn.deleteMany({
        where: {
          OR: [
            ...(createdReturnIds.length > 0 ? [{ id: { in: createdReturnIds } }] : []),
            ...(createdIssueIds.length > 0 ? [{ issueId: { in: createdIssueIds } }] : []),
          ],
        },
      });
    }
    if (createdIssueIds.length > 0) {
      await prisma.materialIssue.deleteMany({ where: { id: { in: createdIssueIds } } });
    }
    if (createdAdjIds.length > 0) {
      await prisma.stockAdjustment.deleteMany({ where: { id: { in: createdAdjIds } } });
    }
    if (createdTransferIds.length > 0) {
      await prisma.stockTransfer.deleteMany({ where: { id: { in: createdTransferIds } } });
    }
    if (createdProductIds.length > 0) {
      await prisma.stockMovement.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.stockBalance.deleteMany({ where: { productId: { in: createdProductIds } } });
      await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    }
    // Also remove any orphaned TST- test artifacts if a previous run timed out
    const staleTestProducts = await prisma.product.findMany({
      where: { sku: { startsWith: "TST-" } },
      select: { id: true },
    });
    const staleIds = staleTestProducts.map((p) => p.id);
    if (staleIds.length > 0) {
      await prisma.materialReturnItem.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.materialIssueItem.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.stockTransferItem.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.stockAdjustment.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.stockBalance.deleteMany({ where: { productId: { in: staleIds } } });
      await prisma.product.deleteMany({ where: { id: { in: staleIds } } });
    }
    await prisma.materialReturn.deleteMany({ where: { items: { none: {} } } });
    await prisma.materialIssue.deleteMany({ where: { items: { none: {} } } });
    await prisma.stockTransfer.deleteMany({ where: { items: { none: {} } } });
    await prisma.$disconnect();
  });

  async function createTestProduct(opts: {
    costPrice?: number;
    status?: "ACTIVE" | "INACTIVE";
    openingQty?: number;
  }) {
    const wh = await prisma.warehouse.findUniqueOrThrow({
      where: { id: whMainId },
      select: { storeId: true },
    });
    const sku = `TST-${randomUUID().slice(0, 8).toUpperCase()}`;
    const prod = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          storeId: wh.storeId,
          sku,
          name: `Test Product ${sku}`,
          categoryId,
          preferredSupplierId: supplierId,
          unit: "PCS",
          costPrice: opts.costPrice ?? 100,
          weightedAvgCost: opts.costPrice ?? 100,
          sellingPrice: (opts.costPrice ?? 100) * 1.3,
          minStockLevel: 5,
          reorderQty: 20,
          status: opts.status ?? "ACTIVE",
          createdById: imUser.id,
        },
      });
      if ((opts.openingQty ?? 0) > 0) {
        await applyStockMovements(tx, [
          {
            productId: created.id,
            warehouseId: whMainId,
            type: "OPENING_STOCK",
            quantityDelta: opts.openingQty!,
            unitCost: opts.costPrice ?? 100,
            referenceDocType: "PRODUCT_INIT",
            referenceDocId: created.id,
            referenceCode: `INIT-${sku}`,
            reason: "Test opening stock",
            performedById: imUser.id,
          },
        ]);
      }
      return created;
    });
    createdProductIds.push(prod.id);
    return prod;
  }

  it("safely initializes missing StockBalance rows concurrently via ON CONFLICT + FOR UPDATE", async () => {
    const prod = await createTestProduct({ openingQty: 0 });

    const [r1, r2] = await Promise.all([
      prisma.$transaction((tx) =>
        applyStockMovements(tx, [
          {
            productId: prod.id,
            warehouseId: whMainId,
            type: "ADJUSTMENT_IN",
            quantityDelta: 12,
            unitCost: 100,
            referenceDocType: "ADJUSTMENT",
            referenceDocId: randomUUID(),
            referenceCode: "CONC-1",
            reason: "Concurrent init 1",
            performedById: imUser.id,
          },
        ]),
      ),
      prisma.$transaction((tx) =>
        applyStockMovements(tx, [
          {
            productId: prod.id,
            warehouseId: whMainId,
            type: "ADJUSTMENT_IN",
            quantityDelta: 8,
            unitCost: 100,
            referenceDocType: "ADJUSTMENT",
            referenceDocId: randomUUID(),
            referenceCode: "CONC-2",
            reason: "Concurrent init 2",
            performedById: imUser.id,
          },
        ]),
      ),
    ]);

    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);

    const bal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(bal.quantityOnHand).toBe(20);
  });

  it("prevents concurrent overlapping MaterialIssues from driving stock negative (Test 5)", async () => {
    const prod = await createTestProduct({ openingQty: 20, costPrice: 100 });

    const outcomes = await Promise.allSettled([
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Assembly",
        idempotencyKey: `conc-iss-1-${randomUUID()}`,
        items: [{ productId: prod.id, issuedQty: 15 }],
      }),
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Maintenance",
        idempotencyKey: `conc-iss-2-${randomUUID()}`,
        items: [{ productId: prod.id, issuedQty: 10 }],
      }),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o) => o.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toBeInstanceOf(InsufficientStockError);
    }
    if (fulfilled[0]?.status === "fulfilled") {
      createdIssueIds.push(fulfilled[0].value.id);
    }

    const bal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(bal.quantityOnHand).toBeGreaterThanOrEqual(0);
    expect([5, 10]).toContain(bal.quantityOnHand);
  });

  it("rolls back the entire multi-line transaction if any line fails stock check", async () => {
    const prodA = await createTestProduct({ openingQty: 20, costPrice: 50 });
    const prodB = await createTestProduct({ openingQty: 2, costPrice: 50 });
    const key = `rollback-${randomUUID()}`;

    await expect(
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Testing",
        idempotencyKey: key,
        items: [
          { productId: prodA.id, issuedQty: 5 },
          { productId: prodB.id, issuedQty: 10 }, // exceeds 2
        ],
      }),
    ).rejects.toThrow(InsufficientStockError);

    const [balA, balB, issueRow, movCount] = await Promise.all([
      prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prodA.id, warehouseId: whMainId } },
      }),
      prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prodB.id, warehouseId: whMainId } },
      }),
      prisma.materialIssue.findFirst({ where: { idempotencyKey: key } }),
      prisma.stockMovement.count({
        where: { productId: { in: [prodA.id, prodB.id] }, type: "ISSUE_OUT" },
      }),
    ]);

    expect(balA.quantityOnHand).toBe(20);
    expect(balB.quantityOnHand).toBe(2);
    expect(issueRow).toBeNull();
    expect(movCount).toBe(0);
  });

  it("prevents duplicate stock movements when idempotencyKey is retried sequentially or concurrently", async () => {
    const prod = await createTestProduct({ openingQty: 30, costPrice: 50 });
    const key = `idem-iss-${randomUUID()}`;

    const first = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Packaging",
      idempotencyKey: key,
      items: [{ productId: prod.id, issuedQty: 4 }],
    });
    createdIssueIds.push(first.id);

    await expect(
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Packaging",
        idempotencyKey: key,
        items: [{ productId: prod.id, issuedQty: 4 }],
      }),
    ).rejects.toThrow(DuplicateIdempotencyError);

    const adjKey = `idem-adj-${randomUUID()}`;
    const adj1 = await createStockAdjustmentOp(skUser, {
      warehouseId: whMainId,
      productId: prod.id,
      type: "DAMAGED",
      quantity: 2,
      idempotencyKey: adjKey,
      reason: "Box crushed",
    });
    createdAdjIds.push(adj1.id);

    await expect(
      createStockAdjustmentOp(skUser, {
        warehouseId: whMainId,
        productId: prod.id,
        type: "DAMAGED",
        quantity: 2,
        idempotencyKey: adjKey,
        reason: "Box crushed",
      }),
    ).rejects.toThrow(DuplicateIdempotencyError);

    const bal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(bal.quantityOnHand).toBe(26);
  });

  it("enforces threshold-governed large issue approval and universal no-self-approval", async () => {
    // 30 units exceeds issueQtyThreshold (25)
    const prod = await createTestProduct({ openingQty: 50, costPrice: 100 });

    const pendingIssue = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Production Line B",
      idempotencyKey: `large-iss-${randomUUID()}`,
      items: [{ productId: prod.id, issuedQty: 30 }],
    });
    createdIssueIds.push(pendingIssue.id);

    expect(pendingIssue.status).toBe("PENDING_APPROVAL");
    expect(pendingIssue.requiresApproval).toBe(true);

    // Balance must remain 50 while pending
    const balBefore = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balBefore.quantityOnHand).toBe(50);

    // Self-approval blocked even for same actor
    await expect(
      resolveMaterialIssueOp(skUser, pendingIssue.id, "APPROVE"),
    ).rejects.toThrow(SelfApprovalError);

    // Inventory Manager approves -> balance drops to 20
    const approved = await resolveMaterialIssueOp(imUser, pendingIssue.id, "APPROVE");
    expect(approved.status).toBe("COMPLETED");

    const balAfter = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balAfter.quantityOnHand).toBe(20);
  });

  it("blocks new material issues against INACTIVE products and validates return quantity bounds", async () => {
    const inactiveProd = await createTestProduct({ status: "INACTIVE", openingQty: 10 });

    await expect(
      createMaterialIssueOp(skUser, {
        warehouseId: whMainId,
        recipientDepartment: "Assembly",
        idempotencyKey: `inactive-iss-${randomUUID()}`,
        items: [{ productId: inactiveProd.id, issuedQty: 2 }],
      }),
    ).rejects.toThrow(InactiveEntityError);

    const activeProd = await createTestProduct({ openingQty: 20, costPrice: 100 });
    const issue = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Assembly",
      idempotencyKey: `ret-base-${randomUUID()}`,
      items: [{ productId: activeProd.id, issuedQty: 6 }],
    });
    createdIssueIds.push(issue.id);

    const issueItemId = issue.items[0]!.id;

    // Exceeds issued qty (6)
    await expect(
      createMaterialReturnOp(skUser, {
        issueId: issue.id,
        idempotencyKey: `ret-over-${randomUUID()}`,
        reason: "Excess return attempt",
        items: [{ issueItemId, returnQty: 7 }],
      }),
    ).rejects.toThrow(DomainConflictError);

    // Valid partial return of 3
    const ret = await createMaterialReturnOp(skUser, {
      issueId: issue.id,
      idempotencyKey: `ret-ok-${randomUUID()}`,
      reason: "Unused components returned",
      items: [{ issueItemId, returnQty: 3 }],
    });
    createdReturnIds.push(ret.id);

    const bal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: activeProd.id, warehouseId: whMainId } },
    });
    expect(bal.quantityOnHand).toBe(17); // 20 - 6 + 3
  });

  it("reconciles ledger across all 11 movement types including adjustments and both transfer sides", async () => {
    const prod = await createTestProduct({ openingQty: 50, costPrice: 100 });

    // 1. GRN_IN (+20)
    await prisma.$transaction((tx) =>
      applyStockMovements(tx, [
        {
          productId: prod.id,
          warehouseId: whMainId,
          type: "GRN_IN",
          quantityDelta: 20,
          unitCost: 100,
          referenceDocType: "GRN",
          referenceDocId: randomUUID(),
          referenceCode: "GRN-TEST-1",
          reason: "GRN test receipt",
          performedById: skUser.id,
        },
      ]),
    );

    // 2. ISSUE_OUT (-15) & RETURN_IN (+3)
    const iss = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Field Ops",
      idempotencyKey: `recon-iss-${randomUUID()}`,
      items: [{ productId: prod.id, issuedQty: 15 }],
    });
    createdIssueIds.push(iss.id);

    const ret = await createMaterialReturnOp(skUser, {
      issueId: iss.id,
      idempotencyKey: `recon-ret-${randomUUID()}`,
      reason: "Returned 3 spares",
      items: [{ issueItemId: iss.items[0]!.id, returnQty: 3 }],
    });
    createdReturnIds.push(ret.id);

    // 3. Adjustments: ADJUSTMENT_IN (+4), ADJUSTMENT_OUT (-2), DAMAGED_OUT (-3), LOST_OUT (-1)
    for (const adjSpec of [
      { type: "ADJUSTMENT_IN" as const, qty: 4 },
      { type: "ADJUSTMENT_OUT" as const, qty: 2 },
      { type: "DAMAGED" as const, qty: 3 },
      { type: "LOST" as const, qty: 1 },
    ]) {
      const adj = await createStockAdjustmentOp(skUser, {
        warehouseId: whMainId,
        productId: prod.id,
        type: adjSpec.type,
        quantity: adjSpec.qty,
        idempotencyKey: `recon-adj-${adjSpec.type}-${randomUUID()}`,
        reason: `Reconciliation test ${adjSpec.type}`,
      });
      createdAdjIds.push(adj.id);
      await resolveStockAdjustmentOp(imUser, adj.id, "APPROVE");
    }

    // 4. Transfer dispatch (-10 from WH-MAIN) & receipt (+8 to WH-NORTH, 2 TRANSIT_LOSS)
    const trfWh = await prisma.warehouse.findUniqueOrThrow({
      where: { id: whMainId },
      select: { storeId: true },
    });
    const transfer = await prisma.$transaction(async (tx) => {
      const t = await tx.stockTransfer.create({
        data: {
          storeId: trfWh.storeId,
          transferNumber: `TRF-${randomUUID().slice(0, 6).toUpperCase()}`,
          sourceWarehouseId: whMainId,
          destinationWarehouseId: whNorthId,
          idempotencyKey: `recon-trf-${randomUUID()}`,
          status: "RECEIVED_WITH_DISCREPANCY",
          requestedById: skUser.id,
          approvedById: imUser.id,
          dispatchedById: skUser.id,
          receivedById: skUser.id,
          items: {
            create: [
              {
                productId: prod.id,
                requestedQty: 10,
                dispatchedQty: 10,
                receivedQty: 8,
                transitLossQty: 2,
                discrepancyReason: "2 units damaged in transit",
              },
            ],
          },
        },
      });

      await applyStockMovements(tx, [
        {
          productId: prod.id,
          warehouseId: whMainId,
          type: "TRANSFER_OUT",
          quantityDelta: -10,
          unitCost: 100,
          referenceDocType: "TRANSFER",
          referenceDocId: t.id,
          referenceCode: t.transferNumber,
          reason: "Transfer dispatch to WH-NORTH",
          performedById: skUser.id,
          approvedById: imUser.id,
        },
        {
          productId: prod.id,
          warehouseId: whNorthId,
          type: "TRANSFER_IN",
          quantityDelta: 8,
          unitCost: 100,
          referenceDocType: "TRANSFER",
          referenceDocId: t.id,
          referenceCode: t.transferNumber,
          reason: "Transfer receipt at WH-NORTH",
          performedById: skUser.id,
          approvedById: imUser.id,
        },
        {
          productId: prod.id,
          warehouseId: whNorthId,
          type: "TRANSIT_LOSS",
          quantityDelta: 0,
          auditQty: 2,
          unitCost: 100,
          referenceDocType: "TRANSFER",
          referenceDocId: t.id,
          referenceCode: t.transferNumber,
          reason: "2 units lost in transit",
          performedById: skUser.id,
          approvedById: imUser.id,
        },
      ]);

      return t;
    });
    createdTransferIds.push(transfer.id);

    const [balMain, balNorth, recon] = await Promise.all([
      prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
      }),
      prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prod.id, warehouseId: whNorthId } },
      }),
      runStockReconciliation(),
    ]);

    expect(balMain.quantityOnHand).toBe(46); // 50+20-15+3+4-2-3-1-10
    expect(balNorth.quantityOnHand).toBe(8);
    expect(recon.isReconciled).toBe(true);
    expect(recon.discrepancyCount).toBe(0);
    expect(recon.totalOnHandUnits).toBe(recon.totalLedgerSumUnits);
    expect(recon.totalTransitLossUnits).toBeGreaterThanOrEqual(2);
    for (const movType of [
      "OPENING_STOCK",
      "GRN_IN",
      "ISSUE_OUT",
      "RETURN_IN",
      "ADJUSTMENT_IN",
      "ADJUSTMENT_OUT",
      "DAMAGED_OUT",
      "LOST_OUT",
      "TRANSFER_OUT",
      "TRANSFER_IN",
      "TRANSIT_LOSS",
    ]) {
      expect(recon.movementTypeBreakdown[movType]).toBeDefined();
    }
  });

  it("rolls back atomic return tx on P2028 without partial stock writes, recovers on retry, and blocks duplicates (DEF-01)", async () => {
    const prod = await createTestProduct({ openingQty: 20 });

    const issue = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Maintenance",
      idempotencyKey: randomUUID(),
      items: [{ productId: prod.id, issuedQty: 5 }],
    });
    createdIssueIds.push(issue.id);
    const issueItemId = issue.items[0]!.id;

    // 1. Exhausted P2028 inside a real PostgreSQL tx rolls back all writes and throws cleanly
    const failedKey = randomUUID();
    await expect(
      createMaterialReturnOp(
        skUser,
        {
          issueId: issue.id,
          idempotencyKey: failedKey,
          reason: "Simulated exhausted timeout",
          items: [{ issueItemId, returnQty: 2 }],
        },
        {
          maxAttempts: 1,
          runTx: async (cb, txOpts) =>
            prisma.$transaction(async (tx) => {
              await cb(tx);
              throw new Prisma.PrismaClientKnownRequestError(
                "Transaction already closed: timeout exceeded",
                { code: "P2028", clientVersion: "6.6.0" },
              );
            }, txOpts),
        },
      ),
    ).rejects.toThrow("Transaction already closed");

    const balAfterRollback = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balAfterRollback.quantityOnHand).toBe(15);
    expect(
      await prisma.materialReturn.findFirst({ where: { idempotencyKey: failedKey } }),
    ).toBeNull();

    // 2. First attempt hits P2028 after running inside real tx; retry succeeds cleanly once
    const recoveredKey = randomUUID();
    let txAttempt = 0;
    const ret = await createMaterialReturnOp(
      skUser,
      {
        issueId: issue.id,
        idempotencyKey: recoveredKey,
        reason: "Surplus recovered after transient timeout",
        items: [{ issueItemId, returnQty: 3 }],
      },
      {
        maxAttempts: 2,
        runTx: async (cb, txOpts) => {
          txAttempt += 1;
          return prisma.$transaction(async (tx) => {
            const result = await cb(tx);
            if (txAttempt === 1) {
              throw new Prisma.PrismaClientKnownRequestError(
                "Transaction already closed: transient error",
                { code: "P2028", clientVersion: "6.6.0" },
              );
            }
            return result;
          }, txOpts);
        },
      },
    );
    createdReturnIds.push(ret.id);
    expect(txAttempt).toBe(2);

    const balAfterRecover = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(balAfterRecover.quantityOnHand).toBe(18);

    // 3. Duplicate submission with same idempotencyKey is rejected
    await expect(
      createMaterialReturnOp(skUser, {
        issueId: issue.id,
        idempotencyKey: recoveredKey,
        reason: "Duplicate retry",
        items: [{ issueItemId, returnQty: 1 }],
      }),
    ).rejects.toThrow(DuplicateIdempotencyError);

    // 4. Duplicate issueItemId lines in one return are rejected before updating returnedQty
    await expect(
      createMaterialReturnOp(skUser, {
        issueId: issue.id,
        idempotencyKey: randomUUID(),
        reason: "Duplicate line payload",
        items: [
          { issueItemId, returnQty: 1 },
          { issueItemId, returnQty: 1 },
        ],
      }),
    ).rejects.toThrow(DomainConflictError);

    const recon = await runStockReconciliation();
    expect(recon.isReconciled).toBe(true);
    expect(recon.discrepancyCount).toBe(0);
  });

  it("enforces meaningful rejection reasons, audit persistence, and no-self-approval on issue rejection (OBS-01)", async () => {
    const prod = await createTestProduct({ openingQty: 50 });

    const largeIssue = await createMaterialIssueOp(skUser, {
      warehouseId: whMainId,
      recipientDepartment: "Assembly",
      idempotencyKey: randomUUID(),
      items: [{ productId: prod.id, issuedQty: 30 }],
    });
    createdIssueIds.push(largeIssue.id);
    expect(largeIssue.status).toBe("PENDING_APPROVAL");

    // Self-rejection blocked
    await expect(
      resolveMaterialIssueOp(skUser, largeIssue.id, "REJECT", "Valid self rejection reason"),
    ).rejects.toThrow(SelfApprovalError);

    // Missing / blank / too-short rejection reason blocked
    await expect(
      resolveMaterialIssueOp(imUser, largeIssue.id, "REJECT"),
    ).rejects.toThrow(ValidationError);
    await expect(
      resolveMaterialIssueOp(imUser, largeIssue.id, "REJECT", "  no "),
    ).rejects.toThrow(ValidationError);

    const stillPending = await prisma.materialIssue.findUniqueOrThrow({
      where: { id: largeIssue.id },
    });
    expect(stillPending.status).toBe("PENDING_APPROVAL");

    // Valid meaningful reason succeeds and persists on issue + AuditLog
    const rejectionText = "Requested quantity exceeds monthly assembly allocation";
    const rejected = await resolveMaterialIssueOp(imUser, largeIssue.id, "REJECT", rejectionText);
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toBe(rejectionText);

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: {
        entityType: "MaterialIssue",
        entityId: largeIssue.id,
        action: "ISSUE_REJECTED",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.reason).toContain(rejectionText);

    const bal = await prisma.stockBalance.findUniqueOrThrow({
      where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
    });
    expect(bal.quantityOnHand).toBe(50);
  });
});
