import { Prisma, type Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertNotSelfApproval, ForbiddenError } from "@/lib/rbac";
import { notifyRoles, notifySupplierUsers, notifyUsersByIds } from "@/server/notifications";
import {
  applyStockMovements,
  DomainConflictError,
  DuplicateIdempotencyError,
  generateDocumentNumber,
  InactiveEntityError,
  runStockTransaction,
  type StockTxOptions,
} from "@/server/stock-engine";

function isUniqueConstraintError(err: unknown, field: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
    return false;
  }
  const target = err.meta?.target;
  return Array.isArray(target) ? target.includes(field) : String(target ?? "").includes(field);
}

/**
 * Updates Global Weighted Average Cost (DEC-14) strictly inside an active transaction,
 * acquiring FOR UPDATE on the Product row to serialize concurrent GRN postings.
 */
async function updateProductGlobalWac(
  tx: Prisma.TransactionClient,
  productId: string,
  addedQty: number,
  unitCost: number,
): Promise<number> {
  if (addedQty <= 0) return unitCost;

  const prodRows = await tx.$queryRaw<
    Array<{ id: string; costPrice: Prisma.Decimal; weightedAvgCost: Prisma.Decimal }>
  >`
    SELECT "id", "costPrice", "weightedAvgCost"
    FROM "Product"
    WHERE "id" = ${productId}
    FOR UPDATE
  `;
  const prod = prodRows[0];
  if (!prod) {
    throw new DomainConflictError(`Product ${productId} not found during WAC update.`);
  }

  const agg = await tx.$queryRaw<Array<{ total_qty: number }>>`
    SELECT COALESCE(SUM("quantityOnHand"), 0)::int AS total_qty
    FROM "StockBalance"
    WHERE "productId" = ${productId}
  `;
  const existingQty = Number(agg[0]?.total_qty ?? 0);
  const currentWac = Number(prod.weightedAvgCost) || Number(prod.costPrice);

  const nextWac =
    existingQty > 0
      ? (existingQty * currentWac + addedQty * unitCost) / (existingQty + addedQty)
      : unitCost;

  const roundedWac = Number(nextWac.toFixed(4));
  await tx.product.update({
    where: { id: productId },
    data: { weightedAvgCost: roundedWac },
  });

  return roundedWac;
}

export async function createPurchaseRequestOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: {
    warehouseId: string;
    idempotencyKey: string;
    notes?: string | null;
    items: Array<{ productId: string; requestedQty: number }>;
  },
) {
  const existing = await prisma.purchaseRequest.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, prNumber: true },
  });
  if (existing) {
    throw new DuplicateIdempotencyError(
      `Duplicate Purchase Request prevented: ${existing.prNumber} already exists.`,
      existing.id,
      existing.prNumber,
    );
  }

  const warehouse = await prisma.warehouse.findUnique({
    where: { id: input.warehouseId },
    select: { id: true, isActive: true, storeId: true },
  });
  if (!warehouse || !warehouse.isActive) {
    throw new InactiveEntityError("Target warehouse is inactive or does not exist.");
  }
  if (actor.storeId && warehouse.storeId !== actor.storeId) {
    throw new DomainConflictError("Cross-store warehouse access denied.");
  }

  const productIds = Array.from(new Set(input.items.map((i) => i.productId)));
  if (productIds.length !== input.items.length) {
    throw new DomainConflictError("Duplicate products in a single Purchase Request are not allowed.");
  }

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, sku: true, status: true, costPrice: true, weightedAvgCost: true },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const item of input.items) {
    const prod = productMap.get(item.productId);
    if (!prod) {
      throw new DomainConflictError(`Product ${item.productId} not found.`);
    }
    if (prod.status !== "ACTIVE") {
      throw new InactiveEntityError(
        `Cannot create Purchase Request for inactive product ${prod.sku}.`,
      );
    }
  }

  try {
    const created = await runStockTransaction(async (tx) => {
      const prNumber = generateDocumentNumber("PR");
      const pr = await tx.purchaseRequest.create({
        data: {
          storeId: warehouse.storeId,
          prNumber,
          warehouseId: input.warehouseId,
          idempotencyKey: input.idempotencyKey,
          status: "PENDING_APPROVAL",
          notes: input.notes?.trim() ? input.notes.trim() : null,
          requestedById: actor.id,
          items: {
            create: input.items.map((line) => {
              const p = productMap.get(line.productId)!;
              return {
                productId: line.productId,
                requestedQty: line.requestedQty,
                estimatedUnitCost: p.weightedAvgCost ?? p.costPrice,
              };
            }),
          },
        },
        include: { items: true },
      });

      await tx.auditLog.create({
        data: {
          entityType: "PurchaseRequest",
          entityId: pr.id,
          action: "PR_CREATED",
          actorId: actor.id,
          reason: `Created ${pr.prNumber} with ${input.items.length} line item(s)`,
        },
      });

      return pr;
    });

    await notifyRoles(["PURCHASE_MANAGER", "ADMIN"], {
      storeId: warehouse.storeId,
      category: "PROCUREMENT",
      title: "New Purchase Request",
      message: `${created.prNumber} submitted for approval (${input.items.length} item${input.items.length === 1 ? "" : "s"}).`,
      href: "/purchases",
      entityType: "PurchaseRequest",
      entityId: created.id,
      eventKey: `pr-created:${created.id}`,
      excludeUserId: actor.id,
    });

    return created;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.purchaseRequest.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, prNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate Purchase Request prevented: ${dupe?.prNumber ?? ""}.`,
        dupe?.id ?? "",
        dupe?.prNumber ?? "",
      );
    }
    throw err;
  }
}

export async function resolvePurchaseRequestOp(
  actor: { id: string; role: Role; storeId?: string | null },
  prId: string,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) {
  const pr = await prisma.purchaseRequest.findUnique({
    where: { id: prId },
    select: { id: true, storeId: true, prNumber: true, status: true, requestedById: true },
  });
  if (!pr) {
    throw new DomainConflictError("Purchase Request not found.");
  }
  if (actor.storeId && pr.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this Purchase Request.");
  }
  if (pr.status !== "PENDING_APPROVAL") {
    throw new DomainConflictError(`Purchase Request ${pr.prNumber} is already ${pr.status}.`);
  }

  assertNotSelfApproval(pr.requestedById, actor.id);

  const updated = await runStockTransaction(async (tx) => {
    const nextStatus = decision === "APPROVE" ? "APPROVED" : "REJECTED";
    const guard = await tx.purchaseRequest.updateMany({
      where: { id: prId, status: "PENDING_APPROVAL" },
      data: {
        status: nextStatus,
        approvedById: actor.id,
        approvedAt: new Date(),
        ...(decision === "REJECT"
          ? { rejectionReason: rejectionReason?.trim() || "Rejected by approver" }
          : {}),
      },
    });
    if (guard.count === 0) {
      throw new DomainConflictError("Purchase Request was resolved concurrently.");
    }

    await tx.auditLog.create({
      data: {
        entityType: "PurchaseRequest",
        entityId: pr.id,
        action: decision === "APPROVE" ? "PR_APPROVED" : "PR_REJECTED",
        actorId: actor.id,
        reason:
          decision === "APPROVE"
            ? `Approved ${pr.prNumber}`
            : rejectionReason?.trim() || `Rejected ${pr.prNumber}`,
      },
    });

    return tx.purchaseRequest.findUniqueOrThrow({ where: { id: pr.id } });
  });

  await notifyUsersByIds([pr.requestedById], {
    category: "PROCUREMENT",
    title: decision === "APPROVE" ? "Purchase Request Approved" : "Purchase Request Rejected",
    message: `${pr.prNumber} was ${decision === "APPROVE" ? "approved" : "rejected"}.`,
    href: "/purchases",
    entityType: "PurchaseRequest",
    entityId: pr.id,
    eventKey: `pr-resolved:${pr.id}:${updated.status}`,
  });

  if (decision === "APPROVE") {
    await notifyRoles(["PURCHASE_MANAGER"], {
      category: "PROCUREMENT",
      title: "Approved PR Ready for PO",
      message: `${pr.prNumber} is approved and ready to convert into a Purchase Order.`,
      href: "/purchases",
      entityType: "PurchaseRequest",
      entityId: pr.id,
      eventKey: `pr-ready-po:${pr.id}`,
      excludeUserId: actor.id,
    });
  }

  return updated;
}

export async function createPurchaseOrderOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: {
    prId?: string | null;
    supplierId: string;
    warehouseId: string;
    idempotencyKey: string;
    expectedDeliveryDate?: string | null;
    notes?: string | null;
    items: Array<{ productId: string; orderedQty: number; unitCost: number }>;
  },
) {
  const existing = await prisma.purchaseOrder.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, poNumber: true },
  });
  if (existing) {
    throw new DuplicateIdempotencyError(
      `Duplicate Purchase Order prevented: ${existing.poNumber} already exists.`,
      existing.id,
      existing.poNumber,
    );
  }

  const [supplier, warehouse] = await Promise.all([
    prisma.supplier.findUnique({
      where: { id: input.supplierId },
      select: { id: true, code: true, name: true, status: true, storeId: true, linkedStoreId: true },
    }),
    prisma.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { id: true, code: true, isActive: true, storeId: true },
    }),
  ]);

  if (!supplier) {
    throw new DomainConflictError("Selected supplier not found.");
  }
  if (supplier.status !== "ACTIVE") {
    throw new InactiveEntityError(
      `Cannot create Purchase Order for inactive supplier ${supplier.code} (${supplier.name}).`,
    );
  }
  if (!warehouse || !warehouse.isActive) {
    throw new InactiveEntityError("Destination warehouse is inactive or does not exist.");
  }
  if (actor.storeId && warehouse.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store warehouse access denied for Purchase Order.");
  }
  if (supplier.storeId && supplier.storeId !== warehouse.storeId) {
    throw new ForbiddenError("Cross-store supplier assignment is not allowed for Purchase Order.");
  }

  const productIds = Array.from(new Set(input.items.map((i) => i.productId)));
  if (productIds.length !== input.items.length) {
    throw new DomainConflictError("Duplicate products in a single Purchase Order are not allowed.");
  }

  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, storeId: warehouse.storeId },
    select: { id: true, sku: true, status: true },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  let totalAmount = 0;
  for (const item of input.items) {
    const prod = productMap.get(item.productId);
    if (!prod) {
      throw new DomainConflictError(`Product ${item.productId} not found.`);
    }
    if (prod.status !== "ACTIVE") {
      throw new InactiveEntityError(
        `Cannot order inactive product ${prod.sku} on a Purchase Order.`,
      );
    }
    totalAmount += item.orderedQty * item.unitCost;
  }

  const normalizedPrId = input.prId?.trim() ? input.prId.trim() : null;

  try {
    const created = await runStockTransaction(async (tx) => {
      const poNumber = generateDocumentNumber("PO");
      if (normalizedPrId) {
        const prGuard = await tx.purchaseRequest.updateMany({
          where: { id: normalizedPrId, status: "APPROVED" },
          data: { status: "CONVERTED" },
        });
        if (prGuard.count === 0) {
          throw new DomainConflictError(
            "Linked Purchase Request must be APPROVED and not already converted.",
          );
        }
      }

      const po = await tx.purchaseOrder.create({
        data: {
          storeId: warehouse.storeId,
          poNumber,
          prId: normalizedPrId,
          supplierId: input.supplierId,
          warehouseId: input.warehouseId,
          idempotencyKey: input.idempotencyKey,
          status: "PENDING_APPROVAL",
          expectedDeliveryDate: input.expectedDeliveryDate?.trim()
            ? new Date(input.expectedDeliveryDate)
            : null,
          totalAmount: Number(totalAmount.toFixed(2)),
          createdById: actor.id,
          notes: input.notes?.trim() ? input.notes.trim() : null,
          items: {
            create: input.items.map((line) => ({
              productId: line.productId,
              orderedQty: line.orderedQty,
              receivedAcceptedQty: 0,
              unitCost: line.unitCost,
            })),
          },
        },
        include: { items: true },
      });

      await tx.auditLog.create({
        data: {
          entityType: "PurchaseOrder",
          entityId: po.id,
          action: "PO_CREATED",
          actorId: actor.id,
          reason: `Prepared ${po.poNumber} for supplier ${supplier.code} (₹${totalAmount.toFixed(2)})`,
        },
      });

      return po;
    });

    await notifyRoles(["ADMIN"], {
      storeId: warehouse.storeId,
      category: "PROCUREMENT",
      title: "PO Pending Approval",
      message: `${created.poNumber} for ${supplier.name} requires Admin approval.`,
      href: "/purchases",
      entityType: "PurchaseOrder",
      entityId: created.id,
      eventKey: `po-created:${created.id}`,
      excludeUserId: actor.id,
    });

    return created;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.purchaseOrder.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, poNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate Purchase Order prevented: ${dupe?.poNumber ?? ""}.`,
        dupe?.id ?? "",
        dupe?.poNumber ?? "",
      );
    }
    if (isUniqueConstraintError(err, "prId")) {
      throw new DomainConflictError("This Purchase Request has already been converted to a PO.");
    }
    throw err;
  }
}

export async function resolvePurchaseOrderOp(
  actor: { id: string; role: Role; storeId?: string | null },
  poId: string,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    select: { id: true, storeId: true, poNumber: true, status: true, createdById: true },
  });
  if (!po) {
    throw new DomainConflictError("Purchase Order not found.");
  }
  if (actor.storeId && po.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this Purchase Order.");
  }
  if (po.status !== "PENDING_APPROVAL") {
    throw new DomainConflictError(`Purchase Order ${po.poNumber} is already ${po.status}.`);
  }

  assertNotSelfApproval(po.createdById, actor.id);

  const updated = await runStockTransaction(async (tx) => {
    const nextStatus = decision === "APPROVE" ? "APPROVED" : "CANCELLED";
    const guard = await tx.purchaseOrder.updateMany({
      where: { id: poId, status: "PENDING_APPROVAL" },
      data: {
        status: nextStatus,
        approvedById: actor.id,
        approvedAt: new Date(),
        ...(decision === "REJECT"
          ? { rejectionReason: rejectionReason?.trim() || "Cancelled by Admin" }
          : {}),
      },
    });
    if (guard.count === 0) {
      throw new DomainConflictError("Purchase Order was resolved concurrently.");
    }

    await tx.auditLog.create({
      data: {
        entityType: "PurchaseOrder",
        entityId: po.id,
        action: decision === "APPROVE" ? "PO_APPROVED" : "PO_CANCELLED",
        actorId: actor.id,
        reason:
          decision === "APPROVE"
            ? `Admin approved ${po.poNumber} for supplier dispatch`
            : rejectionReason?.trim() || `Admin cancelled ${po.poNumber}`,
      },
    });

    return tx.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
  });

  await notifyUsersByIds([po.createdById], {
    category: "PROCUREMENT",
    title: decision === "APPROVE" ? "Purchase Order Approved" : "Purchase Order Cancelled",
    message: `${po.poNumber} was ${decision === "APPROVE" ? "approved" : "cancelled"}.`,
    href: "/purchases",
    entityType: "PurchaseOrder",
    entityId: po.id,
    eventKey: `po-resolved:${po.id}:${updated.status}`,
  });

  if (decision === "APPROVE") {
    await notifyRoles(["STOREKEEPER"], {
      category: "RECEIVING",
      title: "Expected Delivery Scheduled",
      message: `${po.poNumber} has been approved and is awaiting goods receipt.`,
      href: "/receiving",
      entityType: "PurchaseOrder",
      entityId: po.id,
      eventKey: `po-expected-delivery:${po.id}`,
    });
    await notifySupplierUsers(updated.supplierId, {
      category: "SUPPLIER",
      title: "New Purchase Order",
      message: `${po.poNumber} has been assigned to you.`,
      href: "/portal/supplier",
      entityType: "PurchaseOrder",
      entityId: po.id,
      eventKey: `supplier-new-po:${po.id}`,
    });
  }

  return updated;
}

export async function createGoodsReceiptOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: {
    poId: string;
    idempotencyKey: string;
    notes?: string | null;
    items: Array<{
      poItemId: string;
      receivedQty: number;
      acceptedQty: number;
      damagedQty: number;
      rejectedQty: number;
      excessQty: number;
      discrepancyNotes?: string | null;
      batchNumber?: string | null;
      expiryDate?: string | null;
    }>;
  },
  txOptions?: StockTxOptions,
) {
  const existing = await prisma.goodsReceipt.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, grnNumber: true },
  });
  if (existing) {
    throw new DuplicateIdempotencyError(
      `Duplicate GRN prevented: ${existing.grnNumber} already exists for this idempotency key.`,
      existing.id,
      existing.grnNumber,
    );
  }

  try {
    const created = await runStockTransaction(async (tx) => {
      const grnNumber = generateDocumentNumber("GRN");
      const poRows = await tx.$queryRaw<
        Array<{ id: string; storeId: string; poNumber: string; warehouseId: string; status: string }>
      >`
        SELECT "id", "storeId", "poNumber", "warehouseId", "status"::text
        FROM "PurchaseOrder"
        WHERE "id" = ${input.poId}
        FOR UPDATE
      `;
      const po = poRows[0];
      if (!po) {
        throw new DomainConflictError("Purchase Order not found.");
      }
      if (actor.storeId && po.storeId !== actor.storeId) {
        throw new ForbiddenError("Cross-store goods receipt is not allowed.");
      }
      if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED") {
        throw new DomainConflictError(
          `Cannot receive goods against PO ${po.poNumber} in status ${po.status}.`,
        );
      }

      const poItems = await tx.$queryRaw<
        Array<{
          id: string;
          productId: string;
          orderedQty: number;
          receivedAcceptedQty: number;
          unitCost: Prisma.Decimal;
        }>
      >`
        SELECT "id", "productId", "orderedQty", "receivedAcceptedQty", "unitCost"
        FROM "PurchaseOrderItem"
        WHERE "poId" = ${po.id}
        ORDER BY "productId" ASC
        FOR UPDATE
      `;

      const poItemMap = new Map(poItems.map((it) => [it.id, it]));
      const seenPoItemIds = new Set<string>();
      let anyDiscrepancy = false;

      const sortedInputItems = [...input.items]
        .filter((line) => line.receivedQty > 0)
        .sort((a, b) => {
          const pa = poItemMap.get(a.poItemId)?.productId ?? "";
          const pb = poItemMap.get(b.poItemId)?.productId ?? "";
          return pa.localeCompare(pb);
        });

      if (sortedInputItems.length === 0) {
        throw new DomainConflictError("At least one GRN item must have received quantity > 0.");
      }

      const grnItemsToCreate: Array<{
        poItemId: string;
        productId: string;
        orderedQtySnapshot: number;
        receivedQty: number;
        acceptedQty: number;
        damagedQty: number;
        rejectedQty: number;
        excessQty: number;
        discrepancyStatus: "NONE" | "PENDING_VERIFICATION";
        excessDecision: "NONE" | "PENDING";
        defectDecision: "NONE" | "PENDING";
        discrepancyNotes: string | null;
        batchNumber: string | null;
        expiryDate: Date | null;
        unitCost: number;
      }> = [];

      for (const line of sortedInputItems) {
        if (seenPoItemIds.has(line.poItemId)) {
          throw new DomainConflictError("Duplicate PO item line in GRN submission.");
        }
        seenPoItemIds.add(line.poItemId);

        const poItem = poItemMap.get(line.poItemId);
        if (!poItem) {
          throw new DomainConflictError(
            `PO item ${line.poItemId} does not belong to Purchase Order ${po.poNumber}.`,
          );
        }

        if (
          line.acceptedQty + line.damagedQty + line.rejectedQty + line.excessQty !==
          line.receivedQty
        ) {
          throw new DomainConflictError(
            "Received quantity must equal accepted + damaged + rejected + excess.",
          );
        }

        const remainingOrdered =
          Number(poItem.orderedQty) - Number(poItem.receivedAcceptedQty);
        if (line.acceptedQty > remainingOrdered) {
          throw new DomainConflictError(
            `Over-receiving blocked: acceptedQty (${line.acceptedQty}) exceeds remaining ordered quantity (${remainingOrdered}). Route surplus into excessQty for verification.`,
          );
        }

        const hasDefect = line.damagedQty > 0 || line.rejectedQty > 0;
        const hasExcess = line.excessQty > 0;
        const hasLineDiscrepancy = hasDefect || hasExcess;
        if (hasLineDiscrepancy) anyDiscrepancy = true;

        grnItemsToCreate.push({
          poItemId: poItem.id,
          productId: poItem.productId,
          orderedQtySnapshot: Number(poItem.orderedQty),
          receivedQty: line.receivedQty,
          acceptedQty: line.acceptedQty,
          damagedQty: line.damagedQty,
          rejectedQty: line.rejectedQty,
          excessQty: line.excessQty,
          discrepancyStatus: hasLineDiscrepancy ? "PENDING_VERIFICATION" : "NONE",
          excessDecision: hasExcess ? "PENDING" : "NONE",
          defectDecision: hasDefect ? "PENDING" : "NONE",
          discrepancyNotes: line.discrepancyNotes?.trim()
            ? line.discrepancyNotes.trim()
            : null,
          batchNumber: line.batchNumber?.trim() ? line.batchNumber.trim() : null,
          expiryDate: line.expiryDate?.trim() ? new Date(line.expiryDate) : null,
          unitCost: Number(poItem.unitCost),
        });
      }

      const grn = await tx.goodsReceipt.create({
        data: {
          storeId: po.storeId,
          grnNumber,
          poId: po.id,
          warehouseId: po.warehouseId,
          idempotencyKey: input.idempotencyKey,
          status: anyDiscrepancy ? "DISCREPANCY_PENDING" : "CONFIRMED",
          receivedById: actor.id,
          notes: input.notes?.trim() ? input.notes.trim() : null,
          items: {
            create: grnItemsToCreate.map((item) => ({
              poItemId: item.poItemId,
              productId: item.productId,
              orderedQtySnapshot: item.orderedQtySnapshot,
              receivedQty: item.receivedQty,
              acceptedQty: item.acceptedQty,
              damagedQty: item.damagedQty,
              rejectedQty: item.rejectedQty,
              excessQty: item.excessQty,
              discrepancyStatus: item.discrepancyStatus,
              excessDecision: item.excessDecision,
              defectDecision: item.defectDecision,
              discrepancyNotes: item.discrepancyNotes,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
            })),
          },
        },
        include: { items: true },
      });

      const movementEntries = [];
      for (const item of grnItemsToCreate) {
        if (item.acceptedQty > 0) {
          await updateProductGlobalWac(tx, item.productId, item.acceptedQty, item.unitCost);

          await tx.purchaseOrderItem.update({
            where: { id: item.poItemId },
            data: { receivedAcceptedQty: { increment: item.acceptedQty } },
          });

          const poItemRef = poItemMap.get(item.poItemId)!;
          poItemRef.receivedAcceptedQty =
            Number(poItemRef.receivedAcceptedQty) + item.acceptedQty;

          movementEntries.push({
            productId: item.productId,
            warehouseId: po.warehouseId,
            type: "GRN_IN" as const,
            quantityDelta: item.acceptedQty,
            unitCost: item.unitCost,
            referenceDocType: "GRN" as const,
            referenceDocId: grn.id,
            referenceCode: grn.grnNumber,
            reason: `Confirmed GRN accepted delivery against ${po.poNumber}`,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            performedById: actor.id,
          });
        }
      }

      if (movementEntries.length > 0) {
        await applyStockMovements(tx, movementEntries);
      }

      const allReceived = poItems.every(
        (it) => Number(it.receivedAcceptedQty) >= Number(it.orderedQty),
      );
      const anyReceived = poItems.some((it) => Number(it.receivedAcceptedQty) > 0);
      const nextPoStatus = allReceived
        ? "RECEIVED"
        : anyReceived
          ? "PARTIALLY_RECEIVED"
          : "APPROVED";

      if (nextPoStatus !== po.status) {
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { status: nextPoStatus },
        });
      }

      // Close open external vendor dispatch alerts for this PO once internal GRN verification is recorded
      await tx.supplierDispatch.updateMany({
        where: { poId: po.id, status: "SUBMITTED" },
        data: { status: "RECEIVED_BY_WAREHOUSE" },
      });

      await tx.auditLog.create({
        data: {
          entityType: "GoodsReceipt",
          entityId: grn.id,
          action: anyDiscrepancy ? "GRN_RECORDED_WITH_DISCREPANCY" : "GRN_CONFIRMED",
          actorId: actor.id,
          reason: `Recorded ${grn.grnNumber} against ${po.poNumber} (${nextPoStatus})`,
          afterJson: {
            grnNumber: grn.grnNumber,
            poNumber: po.poNumber,
            status: grn.status,
            poStatus: nextPoStatus,
          },
        },
      });

      return grn;
    }, txOptions);

    if (created.status === "DISCREPANCY_PENDING") {
      await notifyRoles(["INVENTORY_MANAGER", "ADMIN", "TQM_AUDITOR"], {
        category: "RECEIVING",
        title: "GRN Discrepancy Pending",
        message: `${created.grnNumber} has damaged, rejected, or excess items requiring verification.`,
        href: "/receiving",
        entityType: "GoodsReceipt",
        entityId: created.id,
        eventKey: `grn-discrepancy:${created.id}`,
        excludeUserId: actor.id,
      });
    } else {
      await notifyRoles(["PURCHASE_MANAGER"], {
        category: "RECEIVING",
        title: "Goods Receipt Confirmed",
        message: `${created.grnNumber} confirmed into warehouse stock.`,
        href: "/receiving",
        entityType: "GoodsReceipt",
        entityId: created.id,
        eventKey: `grn-confirmed:${created.id}`,
        excludeUserId: actor.id,
      });
    }

    return created;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.goodsReceipt.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, grnNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate GRN prevented: ${dupe?.grnNumber ?? ""} already exists.`,
        dupe?.id ?? "",
        dupe?.grnNumber ?? "",
      );
    }
    throw err;
  }
}

export async function verifyGrnDiscrepancyOp(
  actor: { id: string; role: Role; storeId?: string | null },
  grnId: string,
  input: {
    notes?: string | null;
    resolutions: Array<{
      grnItemId: string;
      excessDecision?: "APPROVED_INTO_STOCK" | "RETURNED_TO_SUPPLIER";
      defectDecision?: "RETURNED_TO_SUPPLIER" | "WRITTEN_OFF";
      discrepancyNotes?: string | null;
      logDefect?: boolean;
    }>;
  },
) {
  const preCheck = await prisma.goodsReceipt.findUnique({
    where: { id: grnId },
    select: { id: true, storeId: true, grnNumber: true, status: true, receivedById: true },
  });
  if (!preCheck) {
    throw new DomainConflictError("Goods Receipt (GRN) not found.");
  }
  if (actor.storeId && preCheck.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this GRN.");
  }
  if (preCheck.status !== "DISCREPANCY_PENDING") {
    throw new DomainConflictError(
      `GRN ${preCheck.grnNumber} is in status ${preCheck.status}, not DISCREPANCY_PENDING.`,
    );
  }

  assertNotSelfApproval(preCheck.receivedById, actor.id);

  const updated = await runStockTransaction(async (tx) => {
    const grnRows = await tx.$queryRaw<
      Array<{ id: string; grnNumber: string; poId: string; warehouseId: string; status: string }>
    >`
      SELECT "id", "grnNumber", "poId", "warehouseId", "status"::text
      FROM "GoodsReceipt"
      WHERE "id" = ${grnId}
      FOR UPDATE
    `;
    const grn = grnRows[0];
    if (!grn || grn.status !== "DISCREPANCY_PENDING") {
      throw new DomainConflictError("GRN discrepancy was already verified concurrently.");
    }

    const grnItems = await tx.goodsReceiptItem.findMany({
      where: { grnId },
      include: {
        poItem: { select: { id: true, unitCost: true } },
        product: { select: { id: true, sku: true, name: true } },
      },
      orderBy: { productId: "asc" },
    });

    const resMap = new Map(input.resolutions.map((r) => [r.grnItemId, r]));
    const movementEntries = [];

    for (const item of grnItems) {
      if (item.discrepancyStatus !== "PENDING_VERIFICATION") {
        continue;
      }

      const res = resMap.get(item.id);
      if (!res) {
        throw new DomainConflictError(
          `Resolution required for discrepancy item ${item.product.sku}.`,
        );
      }

      if (item.excessQty > 0 && !res.excessDecision) {
        throw new DomainConflictError(
          `Specify excessDecision for ${item.product.sku} (excess: ${item.excessQty}).`,
        );
      }
      if (item.damagedQty + item.rejectedQty > 0 && !res.defectDecision) {
        throw new DomainConflictError(
          `Specify defectDecision for ${item.product.sku} (damaged/rejected: ${item.damagedQty + item.rejectedQty}).`,
        );
      }

      const nextExcessDecision =
        item.excessQty > 0 ? res.excessDecision! : "NONE";
      const nextDefectDecision =
        item.damagedQty + item.rejectedQty > 0 ? res.defectDecision! : "NONE";

      if (nextExcessDecision === "APPROVED_INTO_STOCK" && item.excessQty > 0) {
        const unitCost = Number(item.poItem.unitCost);
        await updateProductGlobalWac(tx, item.productId, item.excessQty, unitCost);

        await tx.purchaseOrderItem.update({
          where: { id: item.poItemId },
          data: { receivedAcceptedQty: { increment: item.excessQty } },
        });

        movementEntries.push({
          productId: item.productId,
          warehouseId: grn.warehouseId,
          type: "GRN_IN" as const,
          quantityDelta: item.excessQty,
          unitCost,
          referenceDocType: "GRN" as const,
          referenceDocId: grn.id,
          referenceCode: grn.grnNumber,
          reason: `Verified excess delivery approved into stock (${grn.grnNumber})`,
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate,
          performedById: preCheck.receivedById,
          approvedById: actor.id,
        });
      }

      if (item.damagedQty + item.rejectedQty > 0 && res.logDefect !== false) {
        await tx.defectLog.create({
          data: {
            defectCode: generateDocumentNumber("DEF"),
            module: "Goods Receiving (GRN)",
            title: `GRN ${grn.grnNumber} supplier discrepancy on ${item.product.sku}`,
            description: `Damaged: ${item.damagedQty}, Rejected: ${item.rejectedQty}. Decision: ${nextDefectDecision}. ${res.discrepancyNotes ?? ""}`.trim(),
            rootCauseCategory: "PROCESS",
            severity: item.damagedQty + item.rejectedQty >= 10 ? "HIGH" : "MEDIUM",
            status: "OPEN",
            reportedById: actor.id,
          },
        });
      }

      const nextDiscrepancyStatus =
        nextExcessDecision === "APPROVED_INTO_STOCK" && nextDefectDecision === "NONE"
          ? "APPROVED_EXCESS"
          : "RETURNED_OR_WRITTEN_OFF";

      await tx.goodsReceiptItem.update({
        where: { id: item.id },
        data: {
          discrepancyStatus: nextDiscrepancyStatus,
          excessDecision: nextExcessDecision,
          defectDecision: nextDefectDecision,
          ...(res.discrepancyNotes?.trim()
            ? { discrepancyNotes: res.discrepancyNotes.trim() }
            : {}),
        },
      });
    }

    if (movementEntries.length > 0) {
      await applyStockMovements(tx, movementEntries);
    }

    const poItems = await tx.purchaseOrderItem.findMany({
      where: { poId: grn.poId },
      select: { orderedQty: true, receivedAcceptedQty: true },
    });
    const allSatisfied = poItems.every((it) => it.receivedAcceptedQty >= it.orderedQty);
    const anyAccepted = poItems.some((it) => it.receivedAcceptedQty > 0);
    await tx.purchaseOrder.update({
      where: { id: grn.poId },
      data: {
        status: allSatisfied ? "RECEIVED" : anyAccepted ? "PARTIALLY_RECEIVED" : "APPROVED",
      },
    });

    const updatedGrn = await tx.goodsReceipt.update({
      where: { id: grn.id },
      data: {
        status: "DISCREPANCY_RESOLVED",
        verifiedById: actor.id,
        verifiedAt: new Date(),
        ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      },
      include: { items: true },
    });

    await tx.auditLog.create({
      data: {
        entityType: "GoodsReceipt",
        entityId: grn.id,
        action: "GRN_DISCREPANCY_VERIFIED",
        actorId: actor.id,
        reason: `Verified discrepancies on ${grn.grnNumber}`,
      },
    });

    return updatedGrn;
  });

  await notifyUsersByIds([updated.receivedById], {
    category: "RECEIVING",
    title: "GRN Discrepancy Resolved",
    message: `${updated.grnNumber} discrepancy verification is complete.`,
    href: "/receiving",
    entityType: "GoodsReceipt",
    entityId: updated.id,
    eventKey: `grn-verified:${updated.id}`,
  });

  await notifyRoles(["TQM_AUDITOR"], {
    category: "TQM",
    title: "GRN Quality Verification",
    message: `${updated.grnNumber} discrepancy was verified and logged.`,
    href: "/tqm",
    entityType: "GoodsReceipt",
    entityId: updated.id,
    eventKey: `tqm-grn-verified:${updated.id}`,
    excludeUserId: actor.id,
  });

  return updated;
}
