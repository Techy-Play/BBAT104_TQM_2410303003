import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS, SelfApprovalError } from "@/lib/rbac";
import { createProductOp } from "@/server/catalog";
import {
  createGoodsReceiptOp,
  createPurchaseOrderOp,
  createPurchaseRequestOp,
  resolvePurchaseOrderOp,
  resolvePurchaseRequestOp,
  verifyGrnDiscrepancyOp,
} from "@/server/procurement";
import { runStockReconciliation } from "@/server/reconciliation";
import {
  DomainConflictError,
  DuplicateIdempotencyError,
  InactiveEntityError,
  InsufficientStockError,
} from "@/server/stock-engine";
import {
  createStockTransferOp,
  dispatchStockTransferOp,
  receiveStockTransferOp,
  resolveStockTransferOp,
} from "@/server/transfers";

describe(
  "Milestone 4 — Procurement, GRN, Global WAC & Warehouse Transfers Integration",
  () => {
    const createdProductIds: string[] = [];
    const createdPrIds: string[] = [];
    const createdPoIds: string[] = [];
    const createdGrnIds: string[] = [];
    const createdTransferIds: string[] = [];
    const createdSupplierIds: string[] = [];

    let adminUser!: { id: string; role: "ADMIN" };
    let imUser!: { id: string; role: "INVENTORY_MANAGER" };
    let pmUser!: { id: string; role: "PURCHASE_MANAGER" };
    let skUser!: { id: string; role: "STOREKEEPER" };
    let categoryId!: string;
    let supplierId!: string;
    let whMainId!: string;
    let whNorthId!: string;

    beforeAll(async () => {
      const [admin, im, pm, sk, cat, sup, whMain, whNorth] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { email: "admin@stockflow.demo" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "inventory@stockflow.demo" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "purchase@stockflow.demo" } }),
        prisma.user.findUniqueOrThrow({ where: { email: "storekeeper@stockflow.demo" } }),
        prisma.category.findFirstOrThrow(),
        prisma.supplier.findFirstOrThrow({ where: { status: "ACTIVE" } }),
        prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-MAIN" } }),
        prisma.warehouse.findUniqueOrThrow({ where: { code: "WH-NORTH" } }),
      ]);

      adminUser = { id: admin.id, role: "ADMIN" };
      imUser = { id: im.id, role: "INVENTORY_MANAGER" };
      pmUser = { id: pm.id, role: "PURCHASE_MANAGER" };
      skUser = { id: sk.id, role: "STOREKEEPER" };
      categoryId = cat.id;
      supplierId = sup.id;
      whMainId = whMain.id;
      whNorthId = whNorth.id;
    });

    afterAll(async () => {
      if (createdGrnIds.length > 0) {
        await prisma.goodsReceipt.deleteMany({ where: { id: { in: createdGrnIds } } });
      }
      if (createdPoIds.length > 0) {
        await prisma.purchaseOrder.deleteMany({ where: { id: { in: createdPoIds } } });
      }
      if (createdPrIds.length > 0) {
        await prisma.purchaseRequest.deleteMany({ where: { id: { in: createdPrIds } } });
      }
      if (createdTransferIds.length > 0) {
        await prisma.stockTransfer.deleteMany({ where: { id: { in: createdTransferIds } } });
      }
      if (createdProductIds.length > 0) {
        await prisma.defectLog.deleteMany({
          where: {
            OR: [
              { title: { contains: "M4-" } },
              { description: { contains: "M4-" } },
            ],
          },
        });
        await prisma.stockMovement.deleteMany({ where: { productId: { in: createdProductIds } } });
        await prisma.stockBalance.deleteMany({ where: { productId: { in: createdProductIds } } });
        await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
      }
      if (createdSupplierIds.length > 0) {
        await prisma.supplier.deleteMany({ where: { id: { in: createdSupplierIds } } });
      }
      await prisma.$disconnect();
    });

    async function makeActiveProduct(costPrice = 100, openingQty = 0) {
      const sku = `M4-${randomUUID().slice(0, 6).toUpperCase()}`;
      const p = await createProductOp(imUser, {
        sku,
        name: `M4 Product ${sku}`,
        categoryId,
        preferredSupplierId: supplierId,
        unit: "PCS",
        costPrice,
        sellingPrice: costPrice * 1.4,
        minStockLevel: 5,
        reorderQty: 20,
        openingWarehouseId: openingQty > 0 ? whMainId : undefined,
        openingQty,
      });
      createdProductIds.push(p.id);
      return p;
    }

    it("enforces PR -> PO workflow, inactive supplier rejection, and universal no-self-approval", async () => {
      const prod = await makeActiveProduct(120, 0);

      const inactiveSup = await prisma.supplier.create({
        data: {
          code: `SUP-M4-${randomUUID().slice(0, 5).toUpperCase()}`,
          name: "Inactive M4 Supplier",
          contactPerson: "Nobody",
          email: `inact-${randomUUID().slice(0, 5)}@demo.test`,
          phone: "+91-90000-11111",
          status: "INACTIVE",
        },
      });
      createdSupplierIds.push(inactiveSup.id);

      // 1. Storekeeper raises PR
      const pr = await createPurchaseRequestOp(skUser, {
        warehouseId: whMainId,
        idempotencyKey: `pr-${randomUUID()}`,
        notes: "M4 replenishment test",
        items: [{ productId: prod.id, requestedQty: 20 }],
      });
      createdPrIds.push(pr.id);
      expect(pr.status).toBe("PENDING_APPROVAL");

      // Self-approval blocked
      await expect(resolvePurchaseRequestOp(skUser, pr.id, "APPROVE")).rejects.toThrow(
        SelfApprovalError,
      );

      // Purchase Manager approves PR
      const approvedPr = await resolvePurchaseRequestOp(pmUser, pr.id, "APPROVE");
      expect(approvedPr.status).toBe("APPROVED");

      // Inactive supplier blocked for PO
      await expect(
        createPurchaseOrderOp(pmUser, {
          prId: pr.id,
          supplierId: inactiveSup.id,
          warehouseId: whMainId,
          idempotencyKey: `po-inact-${randomUUID()}`,
          items: [{ productId: prod.id, orderedQty: 20, unitCost: 120 }],
        }),
      ).rejects.toThrow(InactiveEntityError);

      // Purchase Manager prepares PO from approved PR
      const po = await createPurchaseOrderOp(pmUser, {
        prId: pr.id,
        supplierId,
        warehouseId: whMainId,
        idempotencyKey: `po-${randomUUID()}`,
        items: [{ productId: prod.id, orderedQty: 20, unitCost: 120 }],
      });
      createdPoIds.push(po.id);
      expect(po.status).toBe("PENDING_APPROVAL");

      const convertedPr = await prisma.purchaseRequest.findUniqueOrThrow({ where: { id: pr.id } });
      expect(convertedPr.status).toBe("CONVERTED");

      // Purchase Manager cannot approve PO (RBAC check)
      expect(hasPermission(pmUser.role, PERMISSIONS.PO_APPROVE)).toBe(false);

      // Admin approves PO
      const approvedPo = await resolvePurchaseOrderOp(adminUser, po.id, "APPROVE");
      expect(approvedPo.status).toBe("APPROVED");
    });

    it("supports partial GRN, blocks duplicate GRN (Test 4) and over-receiving, and serializes concurrent receipts", async () => {
      const prod = await makeActiveProduct(100, 10); // 10 units @ ₹100

      const po = await createPurchaseOrderOp(pmUser, {
        supplierId,
        warehouseId: whMainId,
        idempotencyKey: `po-grn-${randomUUID()}`,
        items: [{ productId: prod.id, orderedQty: 25, unitCost: 200 }],
      });
      createdPoIds.push(po.id);
      await resolvePurchaseOrderOp(adminUser, po.id, "APPROVE");

      const poItemId = po.items[0]!.id;
      const grnKey1 = `grn-part1-${randomUUID()}`;

      // Partial receipt: 10 of 25 @ ₹200 -> Global WAC = (10*100 + 10*200) / 20 = 150
      const grn1 = await createGoodsReceiptOp(skUser, {
        poId: po.id,
        idempotencyKey: grnKey1,
        items: [
          {
            poItemId,
            receivedQty: 10,
            acceptedQty: 10,
            damagedQty: 0,
            rejectedQty: 0,
            excessQty: 0,
          },
        ],
      });
      createdGrnIds.push(grn1.id);
      expect(grn1.status).toBe("CONFIRMED");

      const [prodAfterGrn1, poAfterGrn1, balAfterGrn1] = await Promise.all([
        prisma.product.findUniqueOrThrow({ where: { id: prod.id } }),
        prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } }),
        prisma.stockBalance.findUniqueOrThrow({
          where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
        }),
      ]);
      expect(Number(prodAfterGrn1.weightedAvgCost)).toBe(150);
      expect(poAfterGrn1.status).toBe("PARTIALLY_RECEIVED");
      expect(balAfterGrn1.quantityOnHand).toBe(20);

      // Duplicate GRN rejected (Test 4)
      await expect(
        createGoodsReceiptOp(skUser, {
          poId: po.id,
          idempotencyKey: grnKey1,
          items: [
            {
              poItemId,
              receivedQty: 10,
              acceptedQty: 10,
              damagedQty: 0,
              rejectedQty: 0,
              excessQty: 0,
            },
          ],
        }),
      ).rejects.toThrow(DuplicateIdempotencyError);

      // Over-receiving acceptedQty > remaining (15) rejected
      await expect(
        createGoodsReceiptOp(skUser, {
          poId: po.id,
          idempotencyKey: `grn-over-${randomUUID()}`,
          items: [
            {
              poItemId,
              receivedQty: 20,
              acceptedQty: 20,
              damagedQty: 0,
              rejectedQty: 0,
              excessQty: 0,
            },
          ],
        }),
      ).rejects.toThrow(DomainConflictError);

      // Concurrent receipts of 10 and 10 when only 15 remain -> 1 succeeds, 1 rejects cleanly
      const outcomes = await Promise.allSettled([
        createGoodsReceiptOp(skUser, {
          poId: po.id,
          idempotencyKey: `grn-conc-a-${randomUUID()}`,
          items: [
            {
              poItemId,
              receivedQty: 10,
              acceptedQty: 10,
              damagedQty: 0,
              rejectedQty: 0,
              excessQty: 0,
            },
          ],
        }),
        createGoodsReceiptOp(skUser, {
          poId: po.id,
          idempotencyKey: `grn-conc-b-${randomUUID()}`,
          items: [
            {
              poItemId,
              receivedQty: 10,
              acceptedQty: 10,
              damagedQty: 0,
              rejectedQty: 0,
              excessQty: 0,
            },
          ],
        }),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      if (fulfilled[0]?.status === "fulfilled") {
        createdGrnIds.push(fulfilled[0].value.id);
      }

      const balAfterConc = await prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
      });
      expect(balAfterConc.quantityOnHand).toBe(30); // 10 + 10 + 10 (5 still pending)
    });

    it("holds GRN discrepancies for verification, blocks self-verification, and updates WAC on approved excess", async () => {
      const prod = await makeActiveProduct(100, 10); // 10 @ ₹100
      const po = await createPurchaseOrderOp(pmUser, {
        supplierId,
        warehouseId: whMainId,
        idempotencyKey: `po-disc-${randomUUID()}`,
        items: [{ productId: prod.id, orderedQty: 5, unitCost: 220 }],
      });
      createdPoIds.push(po.id);
      await resolvePurchaseOrderOp(adminUser, po.id, "APPROVE");

      const poItemId = po.items[0]!.id;
      // Receive 10: accepted=3, damaged=2, rejected=1, excess=4
      const grn = await createGoodsReceiptOp(skUser, {
        poId: po.id,
        idempotencyKey: `grn-disc-${randomUUID()}`,
        items: [
          {
            poItemId,
            receivedQty: 10,
            acceptedQty: 3,
            damagedQty: 2,
            rejectedQty: 1,
            excessQty: 4,
            discrepancyNotes: "2 crushed boxes, 1 wrong spec, 4 extra units",
          },
        ],
      });
      createdGrnIds.push(grn.id);
      expect(grn.status).toBe("DISCREPANCY_PENDING");

      // Only accepted=3 should have entered stock so far (10 + 3 = 13)
      const balMid = await prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
      });
      expect(balMid.quantityOnHand).toBe(13);

      const grnItemId = grn.items[0]!.id;

      // Receiver cannot verify own GRN discrepancy
      await expect(
        verifyGrnDiscrepancyOp(skUser, grn.id, {
          resolutions: [
            {
              grnItemId,
              excessDecision: "APPROVED_INTO_STOCK",
              defectDecision: "RETURNED_TO_SUPPLIER",
            },
          ],
        }),
      ).rejects.toThrow(SelfApprovalError);

      // Inventory Manager verifies: approves excess (+4) into stock & returns damaged/rejected
      const verified = await verifyGrnDiscrepancyOp(imUser, grn.id, {
        resolutions: [
          {
            grnItemId,
            excessDecision: "APPROVED_INTO_STOCK",
            defectDecision: "RETURNED_TO_SUPPLIER",
            logDefect: true,
          },
        ],
      });
      expect(verified.status).toBe("DISCREPANCY_RESOLVED");

      const [balFinal, prodFinal] = await Promise.all([
        prisma.stockBalance.findUniqueOrThrow({
          where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
        }),
        prisma.product.findUniqueOrThrow({ where: { id: prod.id } }),
      ]);

      expect(balFinal.quantityOnHand).toBe(17); // 10 + 3 + 4
      // WAC: 10@100 + 3@220 + 4@220 = (1000 + 660 + 880)/17 = 2540/17 = 149.4118
      expect(Number(prodFinal.weightedAvgCost)).toBeCloseTo(149.4118, 3);
    });

    it("executes 4-stage warehouse transfer, rolls back insufficient dispatch, records transit loss, and reconciles", async () => {
      const prod = await makeActiveProduct(100, 12); // 12 in WH-MAIN

      // Same-warehouse transfer blocked
      await expect(
        createStockTransferOp(skUser, {
          sourceWarehouseId: whMainId,
          destinationWarehouseId: whMainId,
          idempotencyKey: `trf-same-${randomUUID()}`,
          items: [{ productId: prod.id, requestedQty: 5 }],
        }),
      ).rejects.toThrow(DomainConflictError);

      // Request transfer of 15 (exceeds 12 to test rollback on dispatch)
      const trfFail = await createStockTransferOp(skUser, {
        sourceWarehouseId: whMainId,
        destinationWarehouseId: whNorthId,
        idempotencyKey: `trf-fail-${randomUUID()}`,
        items: [{ productId: prod.id, requestedQty: 15 }],
      });
      createdTransferIds.push(trfFail.id);

      // Self-approval blocked
      await expect(resolveStockTransferOp(skUser, trfFail.id, "APPROVE")).rejects.toThrow(
        SelfApprovalError,
      );

      await resolveStockTransferOp(imUser, trfFail.id, "APPROVE");

      // Dispatch fails & rolls back status to APPROVED
      await expect(
        dispatchStockTransferOp(skUser, trfFail.id, `dsp-fail-${randomUUID()}`),
      ).rejects.toThrow(InsufficientStockError);

      const stillApproved = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: trfFail.id },
      });
      expect(stillApproved.status).toBe("APPROVED");

      // Valid transfer of 10 units
      const trf = await createStockTransferOp(skUser, {
        sourceWarehouseId: whMainId,
        destinationWarehouseId: whNorthId,
        idempotencyKey: `trf-ok-${randomUUID()}`,
        items: [{ productId: prod.id, requestedQty: 10 }],
      });
      createdTransferIds.push(trf.id);

      await resolveStockTransferOp(imUser, trf.id, "APPROVE");
      const dspKey = `dsp-ok-${randomUUID()}`;
      const dispatched = await dispatchStockTransferOp(skUser, trf.id, dspKey);
      expect(dispatched.status).toBe("DISPATCHED");

      // Duplicate dispatch rejected
      await expect(dispatchStockTransferOp(skUser, trf.id, dspKey)).rejects.toThrow(
        DuplicateIdempotencyError,
      );

      const balSourceMid = await prisma.stockBalance.findUniqueOrThrow({
        where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
      });
      expect(balSourceMid.quantityOnHand).toBe(2); // 12 - 10

      // Receive 8 of 10 (2 transit loss) without reason rejected
      const trfItemId = dispatched.items[0]!.id;
      await expect(
        receiveStockTransferOp(skUser, trf.id, {
          receiveIdempotencyKey: `rec-noreason-${randomUUID()}`,
          items: [{ transferItemId: trfItemId, receivedQty: 8 }],
        }),
      ).rejects.toThrow(DomainConflictError);

      const recKey = `rec-ok-${randomUUID()}`;
      const received = await receiveStockTransferOp(skUser, trf.id, {
        receiveIdempotencyKey: recKey,
        items: [
          {
            transferItemId: trfItemId,
            receivedQty: 8,
            discrepancyReason: "M4-transit-loss 2 units damaged during unload",
          },
        ],
      });
      expect(received.status).toBe("RECEIVED_WITH_DISCREPANCY");

      const [balDest, recon] = await Promise.all([
        prisma.stockBalance.findUniqueOrThrow({
          where: { productId_warehouseId: { productId: prod.id, warehouseId: whNorthId } },
        }),
        runStockReconciliation(),
      ]);

      expect(balDest.quantityOnHand).toBe(8);
      expect(recon.isReconciled).toBe(true);
      expect(recon.discrepancyCount).toBe(0);
    });

    it("rolls back GRN and Transfer dispatch atomically on P2028 and recovers cleanly on transient retry (REL-06)", async () => {
      const prod = await createProductOp(imUser, {
        sku: `TST-M4-REL06-${randomUUID().slice(0, 6).toUpperCase()}`,
        name: "REL-06 GRN/Transfer Rollback Product",
        categoryId,
        preferredSupplierId: supplierId,
        unit: "PCS",
        costPrice: 100,
        sellingPrice: 150,
        minStockLevel: 2,
        reorderQty: 10,
        openingWarehouseId: whMainId,
        openingQty: 5,
      });
      createdProductIds.push(prod.id);

      const po = await createPurchaseOrderOp(pmUser, {
        supplierId,
        warehouseId: whMainId,
        idempotencyKey: `po-rel06-${randomUUID()}`,
        items: [{ productId: prod.id, orderedQty: 10, unitCost: 120 }],
      });
      createdPoIds.push(po.id);
      await resolvePurchaseOrderOp(adminUser, po.id, "APPROVE");
      const poItemId = po.items[0]!.id;

      // 1. Exhausted P2028 on GRN rolls back completely (PO stays APPROVED, stock stays 5)
      await expect(
        createGoodsReceiptOp(
          skUser,
          {
            poId: po.id,
            idempotencyKey: `grn-fail-${randomUUID()}`,
            items: [
              {
                poItemId,
                receivedQty: 4,
                acceptedQty: 4,
                damagedQty: 0,
                rejectedQty: 0,
                excessQty: 0,
              },
            ],
          },
          {
            maxAttempts: 1,
            runTx: async (cb, txOpts) =>
              prisma.$transaction(async (tx) => {
                await cb(tx);
                throw new Prisma.PrismaClientKnownRequestError(
                  "Transaction already closed",
                  { code: "P2028", clientVersion: "6.6.0" },
                );
              }, txOpts),
          },
        ),
      ).rejects.toThrow("Transaction already closed");

      const poUnchanged = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
      expect(poUnchanged.status).toBe("APPROVED");

      // 2. Single-attempt transient P2028 on GRN rolls back & succeeds cleanly on attempt 2
      let grnAttempts = 0;
      const grn = await createGoodsReceiptOp(
        skUser,
        {
          poId: po.id,
          idempotencyKey: `grn-rec-${randomUUID()}`,
          items: [
            {
              poItemId,
              receivedQty: 4,
              acceptedQty: 4,
              damagedQty: 0,
              rejectedQty: 0,
              excessQty: 0,
            },
          ],
        },
        {
          maxAttempts: 2,
          runTx: async (cb, txOpts) => {
            grnAttempts += 1;
            return prisma.$transaction(async (tx) => {
              const out = await cb(tx);
              if (grnAttempts === 1) {
                throw new Prisma.PrismaClientKnownRequestError(
                  "Transaction already closed",
                  { code: "P2028", clientVersion: "6.6.0" },
                );
              }
              return out;
            }, txOpts);
          },
        },
      );
      createdGrnIds.push(grn.id);
      expect(grnAttempts).toBe(2);

      // 3. Single-attempt transient P2028 on Transfer dispatch rolls back & succeeds cleanly on attempt 2
      const trf = await createStockTransferOp(skUser, {
        sourceWarehouseId: whMainId,
        destinationWarehouseId: whNorthId,
        idempotencyKey: `trf-rel06-${randomUUID()}`,
        items: [{ productId: prod.id, requestedQty: 3 }],
      });
      createdTransferIds.push(trf.id);
      await resolveStockTransferOp(imUser, trf.id, "APPROVE");

      let dspAttempts = 0;
      const dsp = await dispatchStockTransferOp(
        skUser,
        trf.id,
        `dsp-rel06-${randomUUID()}`,
        {
          maxAttempts: 2,
          runTx: async (cb, txOpts) => {
            dspAttempts += 1;
            return prisma.$transaction(async (tx) => {
              const out = await cb(tx);
              if (dspAttempts === 1) {
                throw new Prisma.PrismaClientKnownRequestError(
                  "Transaction already closed",
                  { code: "P2028", clientVersion: "6.6.0" },
                );
              }
              return out;
            }, txOpts);
          },
        },
      );
      expect(dspAttempts).toBe(2);
      expect(dsp.status).toBe("DISPATCHED");

      const [balMain, recon] = await Promise.all([
        prisma.stockBalance.findUniqueOrThrow({
          where: { productId_warehouseId: { productId: prod.id, warehouseId: whMainId } },
        }),
        runStockReconciliation(),
      ]);
      expect(balMain.quantityOnHand).toBe(6); // 5 + 4 GRN - 3 Transfer
      expect(recon.isReconciled).toBe(true);
      expect(recon.discrepancyCount).toBe(0);
    });
  },
);
