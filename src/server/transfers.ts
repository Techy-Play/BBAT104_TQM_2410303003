import { Prisma, type Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertNotSelfApproval, ForbiddenError } from "@/lib/rbac";
import { checkAndNotifyLowStock, notifyRoles, notifyUsersByIds } from "@/server/notifications";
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

export async function createStockTransferOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: {
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    idempotencyKey: string;
    notes?: string | null;
    items: Array<{ productId: string; requestedQty: number }>;
  },
) {
  if (input.sourceWarehouseId === input.destinationWarehouseId) {
    throw new DomainConflictError("Source and destination warehouses must be different.");
  }

  const existing = await prisma.stockTransfer.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, transferNumber: true },
  });
  if (existing) {
    throw new DuplicateIdempotencyError(
      `Duplicate Transfer prevented: ${existing.transferNumber} already exists.`,
      existing.id,
      existing.transferNumber,
    );
  }

  const [sourceWh, destWh] = await Promise.all([
    prisma.warehouse.findUnique({
      where: { id: input.sourceWarehouseId },
      select: { id: true, code: true, isActive: true, storeId: true },
    }),
    prisma.warehouse.findUnique({
      where: { id: input.destinationWarehouseId },
      select: { id: true, code: true, isActive: true, storeId: true },
    }),
  ]);

  if (!sourceWh || !sourceWh.isActive) {
    throw new InactiveEntityError("Source warehouse is inactive or does not exist.");
  }
  if (!destWh || !destWh.isActive) {
    throw new InactiveEntityError("Destination warehouse is inactive or does not exist.");
  }
  if (sourceWh.storeId !== destWh.storeId) {
    throw new DomainConflictError("Intra-store transfers must use warehouses from the same store.");
  }
  if (actor.storeId && sourceWh.storeId !== actor.storeId) {
    throw new DomainConflictError("Cross-store warehouse access denied.");
  }

  const productIds = Array.from(new Set(input.items.map((i) => i.productId)));
  if (productIds.length !== input.items.length) {
    throw new DomainConflictError("Duplicate products in a single transfer request are not allowed.");
  }

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, sku: true, status: true },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const item of input.items) {
    const prod = productMap.get(item.productId);
    if (!prod) {
      throw new DomainConflictError(`Product ${item.productId} not found.`);
    }
    if (prod.status !== "ACTIVE") {
      throw new InactiveEntityError(`Cannot transfer inactive product ${prod.sku}.`);
    }
  }

  try {
    const created = await runStockTransaction(async (tx) => {
      const transferNumber = generateDocumentNumber("TRF");
      const transfer = await tx.stockTransfer.create({
        data: {
          storeId: sourceWh.storeId,
          transferNumber,
          sourceWarehouseId: input.sourceWarehouseId,
          destinationWarehouseId: input.destinationWarehouseId,
          idempotencyKey: input.idempotencyKey,
          status: "REQUESTED",
          notes: input.notes?.trim() ? input.notes.trim() : null,
          requestedById: actor.id,
          items: {
            create: input.items.map((line) => ({
              productId: line.productId,
              requestedQty: line.requestedQty,
            })),
          },
        },
        include: { items: true },
      });

      await tx.auditLog.create({
        data: {
          storeId: sourceWh.storeId,
          entityType: "StockTransfer",
          entityId: transfer.id,
          action: "TRANSFER_REQUESTED",
          actorId: actor.id,
          reason: `Requested transfer ${transfer.transferNumber} (${sourceWh.code} -> ${destWh.code})`,
        },
      });

      return transfer;
    });

    await notifyRoles(["INVENTORY_MANAGER", "ADMIN"], {
      storeId: sourceWh.storeId,
      category: "TRANSFER",
      title: "Stock Transfer Requested",
      message: `${created.transferNumber} (${sourceWh.code} -> ${destWh.code}, ${input.items.length} item${input.items.length === 1 ? "" : "s"}) awaits approval.`,
      href: "/warehouses",
      entityType: "StockTransfer",
      entityId: created.id,
      eventKey: `trf-requested:${created.id}`,
      excludeUserId: actor.id,
    });

    return created;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.stockTransfer.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, transferNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate Transfer prevented: ${dupe?.transferNumber ?? ""}.`,
        dupe?.id ?? "",
        dupe?.transferNumber ?? "",
      );
    }
    throw err;
  }
}

export async function resolveStockTransferOp(
  actor: { id: string; role: Role; storeId?: string | null },
  transferId: string,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) {
  const transfer = await prisma.stockTransfer.findUnique({
    where: { id: transferId },
    select: { id: true, storeId: true, transferNumber: true, status: true, requestedById: true },
  });
  if (!transfer) {
    throw new DomainConflictError("Stock Transfer not found.");
  }
  if (actor.storeId && transfer.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store transfer receipt is not allowed.");
  }
  if (actor.storeId && transfer.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this transfer.");
  }
  if (transfer.status !== "REQUESTED") {
    throw new DomainConflictError(
      `Transfer ${transfer.transferNumber} is already ${transfer.status}.`,
    );
  }

  assertNotSelfApproval(transfer.requestedById, actor.id);

  const updated = await runStockTransaction(async (tx) => {
    const nextStatus = decision === "APPROVE" ? "APPROVED" : "REJECTED";
    const guard = await tx.stockTransfer.updateMany({
      where: { id: transferId, status: "REQUESTED" },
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
      throw new DomainConflictError("Transfer was resolved concurrently.");
    }

    await tx.auditLog.create({
      data: {
        entityType: "StockTransfer",
        entityId: transfer.id,
        action: decision === "APPROVE" ? "TRANSFER_APPROVED" : "TRANSFER_REJECTED",
        actorId: actor.id,
        reason:
          decision === "APPROVE"
            ? `Approved ${transfer.transferNumber}`
            : rejectionReason?.trim() || `Rejected ${transfer.transferNumber}`,
      },
    });

    return tx.stockTransfer.findUniqueOrThrow({ where: { id: transfer.id } });
  });

  await notifyUsersByIds([transfer.requestedById], {
    category: "TRANSFER",
    title: decision === "APPROVE" ? "Stock Transfer Approved" : "Stock Transfer Rejected",
    message: `${transfer.transferNumber} was ${decision === "APPROVE" ? "approved" : "rejected"}.`,
    href: "/warehouses",
    entityType: "StockTransfer",
    entityId: transfer.id,
    eventKey: `trf-resolved:${transfer.id}:${updated.status}`,
  });

  if (decision === "APPROVE") {
    await notifyRoles(["STOREKEEPER"], {
      category: "TRANSFER",
      title: "Transfer Ready for Dispatch",
      message: `${transfer.transferNumber} is approved and ready to dispatch.`,
      href: "/warehouses",
      entityType: "StockTransfer",
      entityId: transfer.id,
      eventKey: `trf-ready-dispatch:${transfer.id}`,
    });
  }

  return updated;
}

export async function dispatchStockTransferOp(
  actor: { id: string; role: Role; storeId?: string | null },
  transferId: string,
  dispatchIdempotencyKey: string,
  txOptions?: StockTxOptions,
) {
  const existingByKey = await prisma.stockTransfer.findFirst({
    where: { dispatchIdempotencyKey },
    select: { id: true, transferNumber: true },
  });
  if (existingByKey) {
    throw new DuplicateIdempotencyError(
      `Duplicate dispatch prevented: ${existingByKey.transferNumber} was already dispatched.`,
      existingByKey.id,
      existingByKey.transferNumber,
    );
  }

  const preCheck = await prisma.stockTransfer.findUnique({
    where: { id: transferId },
    include: {
      sourceWarehouse: { select: { code: true, isActive: true } },
      destinationWarehouse: { select: { code: true, isActive: true } },
      items: {
        include: {
          product: { select: { id: true, sku: true, weightedAvgCost: true } },
        },
        orderBy: { productId: "asc" },
      },
    },
  });

  if (!preCheck) {
    throw new DomainConflictError("Stock Transfer not found.");
  }
  if (actor.storeId && preCheck.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store transfer dispatch is not allowed.");
  }
  if (preCheck.status !== "APPROVED") {
    throw new DomainConflictError(
      `Transfer ${preCheck.transferNumber} must be APPROVED before dispatch (current: ${preCheck.status}).`,
    );
  }
  if (!preCheck.sourceWarehouse.isActive || !preCheck.destinationWarehouse.isActive) {
    throw new InactiveEntityError("Source or destination warehouse is inactive.");
  }

  try {
    const dispatched = await runStockTransaction(async (tx) => {
      const guard = await tx.stockTransfer.updateMany({
        where: { id: transferId, status: "APPROVED" },
        data: {
          status: "DISPATCHED",
          dispatchIdempotencyKey,
          dispatchedById: actor.id,
          dispatchedAt: new Date(),
        },
      });
      if (guard.count === 0) {
        throw new DomainConflictError("Transfer was already dispatched concurrently.");
      }

      for (const item of preCheck.items) {
        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { dispatchedQty: item.requestedQty },
        });
      }

      await applyStockMovements(
        tx,
        preCheck.items.map((item) => ({
          productId: item.productId,
          warehouseId: preCheck.sourceWarehouseId,
          type: "TRANSFER_OUT",
          quantityDelta: -item.requestedQty,
          unitCost: item.product.weightedAvgCost,
          referenceDocType: "TRANSFER",
          referenceDocId: preCheck.id,
          referenceCode: preCheck.transferNumber,
          reason: `Dispatched ${preCheck.transferNumber} to ${preCheck.destinationWarehouse.code} (In-Transit)`,
          performedById: actor.id,
          approvedById: preCheck.approvedById,
        })),
      );

      await tx.auditLog.create({
        data: {
          entityType: "StockTransfer",
          entityId: preCheck.id,
          action: "TRANSFER_DISPATCHED",
          actorId: actor.id,
          reason: `Dispatched ${preCheck.transferNumber} from ${preCheck.sourceWarehouse.code} to ${preCheck.destinationWarehouse.code}`,
        },
      });

      return tx.stockTransfer.findUniqueOrThrow({
        where: { id: preCheck.id },
        include: { items: true },
      });
    }, txOptions);

    await notifyRoles(["STOREKEEPER"], {
      category: "TRANSFER",
      title: "In-Transit Stock Dispatched",
      message: `${preCheck.transferNumber} (${preCheck.sourceWarehouse.code} -> ${preCheck.destinationWarehouse.code}) is in transit and awaiting receipt.`,
      href: "/warehouses",
      entityType: "StockTransfer",
      entityId: preCheck.id,
      eventKey: `trf-dispatched:${preCheck.id}`,
      excludeUserId: actor.id,
    });

    await checkAndNotifyLowStock(preCheck.items.map((it) => it.productId));

    return dispatched;
  } catch (err) {
    if (isUniqueConstraintError(err, "dispatchIdempotencyKey")) {
      throw new DuplicateIdempotencyError(
        `Duplicate dispatch prevented for ${preCheck.transferNumber}.`,
        preCheck.id,
        preCheck.transferNumber,
      );
    }
    throw err;
  }
}

export async function receiveStockTransferOp(
  actor: { id: string; role: Role; storeId?: string | null },
  transferId: string,
  input: {
    receiveIdempotencyKey: string;
    items: Array<{
      transferItemId: string;
      receivedQty: number;
      discrepancyReason?: string | null;
    }>;
  },
) {
  const existingByKey = await prisma.stockTransfer.findFirst({
    where: { receiveIdempotencyKey: input.receiveIdempotencyKey },
    select: { id: true, transferNumber: true },
  });
  if (existingByKey) {
    throw new DuplicateIdempotencyError(
      `Duplicate transfer receipt prevented: ${existingByKey.transferNumber} was already received.`,
      existingByKey.id,
      existingByKey.transferNumber,
    );
  }

  const transfer = await prisma.stockTransfer.findUnique({
    where: { id: transferId },
    include: {
      sourceWarehouse: { select: { code: true } },
      destinationWarehouse: { select: { code: true, isActive: true } },
      items: {
        include: {
          product: { select: { id: true, sku: true, weightedAvgCost: true } },
        },
        orderBy: { productId: "asc" },
      },
    },
  });

  if (!transfer) {
    throw new DomainConflictError("Stock Transfer not found.");
  }
  if (actor.storeId && transfer.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store transfer receipt is not allowed.");
  }
  if (transfer.status !== "DISPATCHED") {
    throw new DomainConflictError(
      `Transfer ${transfer.transferNumber} must be DISPATCHED before receipt (current: ${transfer.status}).`,
    );
  }
  if (!transfer.destinationWarehouse.isActive) {
    throw new InactiveEntityError("Destination warehouse is inactive.");
  }

  const inputMap = new Map(input.items.map((it) => [it.transferItemId, it]));
  let hasTransitLoss = false;

  for (const item of transfer.items) {
    const rec = inputMap.get(item.id);
    if (!rec) {
      throw new DomainConflictError(
        `Missing receipt quantity for transfer item ${item.product.sku}.`,
      );
    }
    if (rec.receivedQty < 0 || rec.receivedQty > item.dispatchedQty) {
      throw new DomainConflictError(
        `Invalid receivedQty (${rec.receivedQty}) for ${item.product.sku}: must be between 0 and dispatchedQty (${item.dispatchedQty}).`,
      );
    }
    const loss = item.dispatchedQty - rec.receivedQty;
    if (loss > 0) {
      hasTransitLoss = true;
      const trimmedReason = rec.discrepancyReason?.trim() ?? "";
      if (trimmedReason.length < 5) {
        throw new DomainConflictError(
          `Provide a meaningful discrepancy reason (at least 5 characters) when receivedQty (${rec.receivedQty}) < dispatchedQty (${item.dispatchedQty}) for ${item.product.sku}.`,
        );
      }
    }
  }

  const nextStatus = hasTransitLoss ? "RECEIVED_WITH_DISCREPANCY" : "RECEIVED";

  try {
    const received = await runStockTransaction(async (tx) => {
      const guard = await tx.stockTransfer.updateMany({
        where: { id: transferId, status: "DISPATCHED" },
        data: {
          status: nextStatus,
          receiveIdempotencyKey: input.receiveIdempotencyKey,
          receivedById: actor.id,
          receivedAt: new Date(),
        },
      });
      if (guard.count === 0) {
        throw new DomainConflictError("Transfer was already received concurrently.");
      }

      const movements = [];
      for (const item of transfer.items) {
        const rec = inputMap.get(item.id)!;
        const transitLossQty = item.dispatchedQty - rec.receivedQty;

        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: {
            receivedQty: rec.receivedQty,
            transitLossQty,
            discrepancyReason:
              transitLossQty > 0 ? rec.discrepancyReason?.trim() ?? null : null,
          },
        });

        if (rec.receivedQty > 0) {
          movements.push({
            productId: item.productId,
            warehouseId: transfer.destinationWarehouseId,
            type: "TRANSFER_IN" as const,
            quantityDelta: rec.receivedQty,
            unitCost: item.product.weightedAvgCost,
            referenceDocType: "TRANSFER" as const,
            referenceDocId: transfer.id,
            referenceCode: transfer.transferNumber,
            reason: `Received ${transfer.transferNumber} from ${transfer.sourceWarehouse.code}`,
            performedById: actor.id,
            approvedById: transfer.approvedById,
          });
        }

        if (transitLossQty > 0) {
          movements.push({
            productId: item.productId,
            warehouseId: transfer.destinationWarehouseId,
            type: "TRANSIT_LOSS" as const,
            quantityDelta: 0,
            auditQty: transitLossQty,
            unitCost: item.product.weightedAvgCost,
            referenceDocType: "TRANSFER" as const,
            referenceDocId: transfer.id,
            referenceCode: transfer.transferNumber,
            reason: `Transit loss (${transitLossQty} units) on ${transfer.transferNumber}: ${rec.discrepancyReason}`,
            performedById: actor.id,
            approvedById: transfer.approvedById,
          });

          await tx.defectLog.create({
            data: {
              defectCode: generateDocumentNumber("DEF"),
              module: "Warehouse Transfer",
              title: `Transit loss of ${transitLossQty} ${item.product.sku} on ${transfer.transferNumber}`,
              description: `Dispatched ${item.dispatchedQty} from ${transfer.sourceWarehouse.code}, received ${rec.receivedQty} at ${transfer.destinationWarehouse.code}. Reason: ${rec.discrepancyReason}`,
              rootCauseCategory: "PROCESS",
              severity: transitLossQty >= 10 ? "HIGH" : "MEDIUM",
              status: "OPEN",
              reportedById: actor.id,
            },
          });
        }
      }

      if (movements.length > 0) {
        await applyStockMovements(tx, movements);
      }

      await tx.auditLog.create({
        data: {
          entityType: "StockTransfer",
          entityId: transfer.id,
          action: hasTransitLoss ? "TRANSFER_RECEIVED_WITH_LOSS" : "TRANSFER_RECEIVED",
          actorId: actor.id,
          reason: `Confirmed receipt of ${transfer.transferNumber} at ${transfer.destinationWarehouse.code} (${nextStatus})`,
        },
      });

      return tx.stockTransfer.findUniqueOrThrow({
        where: { id: transfer.id },
        include: { items: true },
      });
    });

    if (received.status === "RECEIVED_WITH_DISCREPANCY") {
      await notifyRoles(["INVENTORY_MANAGER", "ADMIN", "TQM_AUDITOR"], {
        category: "TQM",
        title: "Transfer Transit Loss Logged",
        message: `${transfer.transferNumber} received at ${transfer.destinationWarehouse.code} with transit loss discrepancy.`,
        href: "/warehouses",
        entityType: "StockTransfer",
        entityId: transfer.id,
        eventKey: `trf-loss:${transfer.id}`,
        excludeUserId: actor.id,
      });
    } else {
      await notifyUsersByIds([transfer.requestedById], {
        category: "TRANSFER",
        title: "Stock Transfer Received",
        message: `${transfer.transferNumber} was received cleanly at ${transfer.destinationWarehouse.code}.`,
        href: "/warehouses",
        entityType: "StockTransfer",
        entityId: transfer.id,
        eventKey: `trf-received:${transfer.id}`,
      });
    }

    return received;
  } catch (err) {
    if (isUniqueConstraintError(err, "receiveIdempotencyKey")) {
      throw new DuplicateIdempotencyError(
        `Duplicate receipt prevented for ${transfer.transferNumber}.`,
        transfer.id,
        transfer.transferNumber,
      );
    }
    throw err;
  }
}
