import { Prisma, type AdjustmentType, type Role, type StockMovementType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  assertNotSelfApproval,
  ForbiddenError,
  hasPermission,
  PERMISSIONS,
  type Permission,
} from "@/lib/rbac";
import { ValidationError } from "@/lib/validations";
import { checkAndNotifyLowStock, notifyRoles, notifyUsersByIds } from "@/server/notifications";
import {
  applyStockMovements,
  DomainConflictError,
  DuplicateIdempotencyError,
  generateDocumentNumber,
  InactiveEntityError,
  runStockTransaction,
} from "@/server/stock-engine";

export interface IssueLineInput {
  productId: string;
  issuedQty: number;
  batchNumber?: string | null;
  expiryDate?: Date | null;
}

export interface CreateMaterialIssueInput {
  warehouseId: string;
  recipientDepartment: string;
  recipientName?: string | null;
  idempotencyKey: string;
  notes?: string | null;
  items: IssueLineInput[];
}

export interface ReturnLineInput {
  issueItemId: string;
  returnQty: number;
  batchNumber?: string | null;
  expiryDate?: Date | null;
}

export interface CreateMaterialReturnInput {
  issueId: string;
  idempotencyKey: string;
  reason: string;
  items: ReturnLineInput[];
}

export interface CreateAdjustmentInput {
  warehouseId: string;
  productId: string;
  type: AdjustmentType;
  quantity: number;
  idempotencyKey: string;
  reason: string;
}

function isUniqueConstraintError(err: unknown, field: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
    return false;
  }
  const target = err.meta?.target;
  return Array.isArray(target) ? target.includes(field) : String(target ?? "").includes(field);
}

export async function createMaterialIssueOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: CreateMaterialIssueInput,
) {
  const existingByKey = await prisma.materialIssue.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, issueNumber: true },
  });
  if (existingByKey) {
    throw new DuplicateIdempotencyError(
      `Duplicate submission prevented: issue ${existingByKey.issueNumber} already exists for this idempotency key.`,
      existingByKey.id,
      existingByKey.issueNumber,
    );
  }

  const warehouse = await prisma.warehouse.findUnique({
    where: { id: input.warehouseId },
    select: { id: true, code: true, isActive: true, storeId: true },
  });
  if (!warehouse || !warehouse.isActive) {
    throw new InactiveEntityError("Selected warehouse is inactive or does not exist.");
  }
  if (actor.storeId && warehouse.storeId !== actor.storeId) {
    throw new DomainConflictError("Cross-store warehouse access denied.");
  }

  const productIds = Array.from(new Set(input.items.map((i) => i.productId)));
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, sku: true, name: true, status: true, weightedAvgCost: true },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  let totalQty = 0;
  let totalEstimatedValue = 0;
  for (const line of input.items) {
    const product = productMap.get(line.productId);
    if (!product) {
      throw new DomainConflictError(`Product ${line.productId} not found.`);
    }
    if (product.status !== "ACTIVE") {
      throw new InactiveEntityError(
        `Cannot issue inactive or discontinued product ${product.sku} (${product.name}).`,
      );
    }
    totalQty += line.issuedQty;
    totalEstimatedValue += line.issuedQty * Number(product.weightedAvgCost);
  }

  const settings = await prisma.systemSetting.upsert({
    where: { id: "GLOBAL" },
    update: {},
    create: {
      id: "GLOBAL",
      currencyCode: "INR",
      currencySymbol: "₹",
      adjustmentQtyThreshold: 25,
      adjustmentValueThreshold: 10000.0,
      issueQtyThreshold: 25,
      issueValueThreshold: 10000.0,
    },
  });

  const requiresApproval =
    totalQty > settings.issueQtyThreshold ||
    totalEstimatedValue > Number(settings.issueValueThreshold);

  try {
    const createdIssue = await runStockTransaction(async (tx) => {
      const issueNumber = generateDocumentNumber("ISS");
      const created = await tx.materialIssue.create({
        data: {
          storeId: warehouse.storeId,
          issueNumber,
          warehouseId: input.warehouseId,
          recipientDepartment: input.recipientDepartment,
          recipientName: input.recipientName ?? null,
          idempotencyKey: input.idempotencyKey,
          status: requiresApproval ? "PENDING_APPROVAL" : "COMPLETED",
          requiresApproval,
          totalQty,
          totalEstimatedValue,
          issuedById: actor.id,
          notes: input.notes ?? null,
          items: {
            create: input.items.map((line) => ({
              productId: line.productId,
              issuedQty: line.issuedQty,
              returnedQty: 0,
              unitCost: productMap.get(line.productId)!.weightedAvgCost,
            })),
          },
        },
        include: { items: true },
      });

      if (!requiresApproval) {
        await applyStockMovements(
          tx,
          input.items.map((line) => ({
            productId: line.productId,
            warehouseId: input.warehouseId,
            type: "ISSUE_OUT",
            quantityDelta: -line.issuedQty,
            unitCost: productMap.get(line.productId)!.weightedAvgCost,
            referenceDocType: "MATERIAL_ISSUE",
            referenceDocId: created.id,
            referenceCode: created.issueNumber,
            reason: `Material issue to ${input.recipientDepartment}`,
            batchNumber: line.batchNumber ?? null,
            expiryDate: line.expiryDate ?? null,
            performedById: actor.id,
          })),
        );
      }

      await tx.auditLog.create({
        data: {
          entityType: "MaterialIssue",
          entityId: created.id,
          action: requiresApproval ? "ISSUE_PENDING_APPROVAL" : "ISSUE_COMPLETED",
          actorId: actor.id,
          reason: requiresApproval
            ? `Issue ${created.issueNumber} exceeded threshold (${totalQty} units / ₹${totalEstimatedValue.toFixed(2)}); pending approval`
            : `Immediate material issue ${created.issueNumber} to ${input.recipientDepartment}`,
          afterJson: {
            issueNumber: created.issueNumber,
            status: created.status,
            totalQty,
            totalEstimatedValue,
          },
        },
      });

      return created;
    });

    if (createdIssue.status === "PENDING_APPROVAL") {
      await notifyRoles(["INVENTORY_MANAGER", "ADMIN"], {
        storeId: warehouse.storeId,
        category: "INVENTORY",
        title: "Material Issue Pending Approval",
        message: `${createdIssue.issueNumber} for ${input.recipientDepartment} exceeds threshold and awaits approval.`,
        href: "/inventory",
        entityType: "MaterialIssue",
        entityId: createdIssue.id,
        eventKey: `issue-pending:${createdIssue.id}`,
        excludeUserId: actor.id,
      });
    } else {
      await checkAndNotifyLowStock(input.items.map((i) => i.productId));
    }

    return createdIssue;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.materialIssue.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, issueNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate submission prevented: issue ${dupe?.issueNumber ?? ""} already exists.`,
        dupe?.id ?? "",
        dupe?.issueNumber ?? "",
      );
    }
    throw err;
  }
}

export async function resolveMaterialIssueOp(
  actor: { id: string; role: Role; storeId?: string | null },
  issueId: string,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) {
  const issue = await prisma.materialIssue.findUnique({
    where: { id: issueId },
    include: {
      warehouse: { select: { id: true, isActive: true } },
      items: {
        include: {
          product: {
            select: { id: true, sku: true, name: true, status: true, weightedAvgCost: true },
          },
        },
      },
    },
  });

  if (!issue) {
    throw new DomainConflictError("Material issue not found.");
  }
  if (actor.storeId && issue.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this material issue.");
  }
  if (issue.status !== "PENDING_APPROVAL") {
    throw new DomainConflictError(`Issue ${issue.issueNumber} is already ${issue.status}.`);
  }

  assertNotSelfApproval(issue.issuedById, actor.id);

  if (decision === "REJECT") {
    const trimmedReason = rejectionReason?.trim() ?? "";
    if (trimmedReason.length < 5) {
      throw new ValidationError(
        "Provide a meaningful rejection reason (at least 5 characters) when rejecting a material issue.",
      );
    }

    const rejected = await runStockTransaction(async (tx) => {
      const guard = await tx.materialIssue.updateMany({
        where: { id: issueId, status: "PENDING_APPROVAL" },
        data: {
          status: "REJECTED",
          approvedById: actor.id,
          approvedAt: new Date(),
          rejectionReason: trimmedReason,
        },
      });
      if (guard.count === 0) {
        throw new DomainConflictError("Issue status changed concurrently.");
      }

      await tx.auditLog.create({
        data: {
          entityType: "MaterialIssue",
          entityId: issueId,
          action: "ISSUE_REJECTED",
          actorId: actor.id,
          reason: `Rejected ${issue.issueNumber}: ${trimmedReason}`,
        },
      });

      return tx.materialIssue.findUniqueOrThrow({ where: { id: issueId } });
    });

    await notifyUsersByIds([issue.issuedById], {
      category: "INVENTORY",
      title: "Material Issue Rejected",
      message: `${issue.issueNumber} was rejected: ${trimmedReason}`,
      href: "/inventory",
      entityType: "MaterialIssue",
      entityId: issueId,
      eventKey: `issue-rejected:${issueId}`,
    });

    return rejected;
  }

  if (!issue.warehouse.isActive) {
    throw new InactiveEntityError("Cannot approve issue for an inactive warehouse.");
  }

  for (const item of issue.items) {
    if (item.product.status !== "ACTIVE") {
      throw new InactiveEntityError(
        `Cannot approve issue: product ${item.product.sku} is no longer ACTIVE.`,
      );
    }
  }

  const approved = await runStockTransaction(async (tx) => {
    const guard = await tx.materialIssue.updateMany({
      where: { id: issueId, status: "PENDING_APPROVAL" },
      data: {
        status: "COMPLETED",
        approvedById: actor.id,
        approvedAt: new Date(),
      },
    });
    if (guard.count === 0) {
      throw new DomainConflictError("Issue was already resolved concurrently.");
    }

    await applyStockMovements(
      tx,
      issue.items.map((item) => ({
        productId: item.productId,
        warehouseId: issue.warehouseId,
        type: "ISSUE_OUT",
        quantityDelta: -item.issuedQty,
        unitCost: item.unitCost,
        referenceDocType: "MATERIAL_ISSUE",
        referenceDocId: issue.id,
        referenceCode: issue.issueNumber,
        reason: `Approved large material issue to ${issue.recipientDepartment}`,
        performedById: issue.issuedById,
        approvedById: actor.id,
      })),
    );

    await tx.auditLog.create({
      data: {
        entityType: "MaterialIssue",
        entityId: issue.id,
        action: "ISSUE_APPROVED",
        actorId: actor.id,
        reason: `Approved large material issue ${issue.issueNumber}`,
      },
    });

    return tx.materialIssue.findUniqueOrThrow({
      where: { id: issue.id },
      include: { items: true },
    });
  });

  await notifyUsersByIds([issue.issuedById], {
    category: "INVENTORY",
    title: "Material Issue Approved",
    message: `${issue.issueNumber} was approved and stock has been deducted.`,
    href: "/inventory",
    entityType: "MaterialIssue",
    entityId: issue.id,
    eventKey: `issue-approved:${issue.id}`,
  });

  await checkAndNotifyLowStock(issue.items.map((item) => item.productId));

  return approved;
}

export async function createMaterialReturnOp(
  actor: { id: string; role: Role },
  input: CreateMaterialReturnInput,
  txOptions?: {
    maxAttempts?: number;
    runTx?: <R>(
      cb: (tx: Prisma.TransactionClient) => Promise<R>,
      txOpts: { maxWait: number; timeout: number },
    ) => Promise<R>;
  },
) {
  const existingByKey = await prisma.materialReturn.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, returnNumber: true },
  });
  if (existingByKey) {
    throw new DuplicateIdempotencyError(
      `Duplicate return prevented: ${existingByKey.returnNumber} already processed.`,
      existingByKey.id,
      existingByKey.returnNumber,
    );
  }

  try {
    return await runStockTransaction(async (tx) => {
      const issue = await tx.materialIssue.findUnique({
        where: { id: input.issueId },
        select: { id: true, storeId: true, issueNumber: true, warehouseId: true, status: true },
      });

      if (!issue) {
        throw new DomainConflictError("Referenced material issue not found.");
      }
      if (issue.status !== "COMPLETED") {
        throw new DomainConflictError(
          `Cannot return items against issue ${issue.issueNumber} in status ${issue.status}.`,
        );
      }

      const returnNumber = generateDocumentNumber("RET");
      const sortedLines = [...input.items].sort((a, b) =>
        a.issueItemId.localeCompare(b.issueItemId),
      );
      const seenItemIds = new Set<string>();
      for (const line of sortedLines) {
        if (seenItemIds.has(line.issueItemId)) {
          throw new DomainConflictError(
            "Duplicate issue item lines are not allowed in a single material return.",
          );
        }
        seenItemIds.add(line.issueItemId);
      }
      const lockedItems = new Map<
        string,
        { id: string; productId: string; issuedQty: number; returnedQty: number; unitCost: Prisma.Decimal }
      >();

      for (const line of sortedLines) {
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            issueId: string;
            productId: string;
            issuedQty: number;
            returnedQty: number;
            unitCost: Prisma.Decimal;
          }>
        >`
          SELECT "id", "issueId", "productId", "issuedQty", "returnedQty", "unitCost"
          FROM "MaterialIssueItem"
          WHERE "id" = ${line.issueItemId} AND "issueId" = ${issue.id}
          FOR UPDATE
        `;
        const row = rows[0];
        if (!row) {
          throw new DomainConflictError(
            `Issue line item ${line.issueItemId} does not belong to issue ${issue.issueNumber}.`,
          );
        }
        const remainingReturnable = Number(row.issuedQty) - Number(row.returnedQty);
        if (line.returnQty > remainingReturnable) {
          throw new DomainConflictError(
            `Return quantity (${line.returnQty}) exceeds remaining issued quantity (${remainingReturnable}).`,
          );
        }
        lockedItems.set(line.issueItemId, {
          id: row.id,
          productId: row.productId,
          issuedQty: Number(row.issuedQty),
          returnedQty: Number(row.returnedQty),
          unitCost: row.unitCost,
        });
      }

      const createdReturn = await tx.materialReturn.create({
        data: {
          storeId: issue.storeId,
          returnNumber,
          issueId: issue.id,
          warehouseId: issue.warehouseId,
          idempotencyKey: input.idempotencyKey,
          reason: input.reason,
          returnedById: actor.id,
          items: {
            create: sortedLines.map((line) => ({
              issueItemId: line.issueItemId,
              productId: lockedItems.get(line.issueItemId)!.productId,
              returnQty: line.returnQty,
            })),
          },
        },
        include: { items: true },
      });

      for (const line of sortedLines) {
        await tx.materialIssueItem.update({
          where: { id: line.issueItemId },
          data: { returnedQty: { increment: line.returnQty } },
        });
      }

      await applyStockMovements(
        tx,
        sortedLines.map((line) => {
          const item = lockedItems.get(line.issueItemId)!;
          return {
            productId: item.productId,
            warehouseId: issue.warehouseId,
            type: "RETURN_IN",
            quantityDelta: line.returnQty,
            unitCost: item.unitCost,
            referenceDocType: "MATERIAL_RETURN",
            referenceDocId: createdReturn.id,
            referenceCode: createdReturn.returnNumber,
            reason: `Return against ${issue.issueNumber}: ${input.reason}`,
            batchNumber: line.batchNumber ?? null,
            expiryDate: line.expiryDate ?? null,
            performedById: actor.id,
          };
        }),
      );

      await tx.auditLog.create({
        data: {
          entityType: "MaterialReturn",
          entityId: createdReturn.id,
          action: "MATERIAL_RETURN",
          actorId: actor.id,
          reason: `${createdReturn.returnNumber} against ${issue.issueNumber}: ${input.reason}`,
        },
      });

      return createdReturn;
    }, txOptions);
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.materialReturn.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, returnNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate return prevented: ${dupe?.returnNumber ?? ""} already processed.`,
        dupe?.id ?? "",
        dupe?.returnNumber ?? "",
      );
    }
    throw err;
  }
}

export async function createStockAdjustmentOp(
  actor: { id: string; role: Role },
  input: CreateAdjustmentInput,
) {
  const existingByKey = await prisma.stockAdjustment.findFirst({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true, adjNumber: true },
  });
  if (existingByKey) {
    throw new DuplicateIdempotencyError(
      `Duplicate adjustment prevented: ${existingByKey.adjNumber} already exists.`,
      existingByKey.id,
      existingByKey.adjNumber,
    );
  }

  const [warehouse, product, settings] = await Promise.all([
    prisma.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { id: true, isActive: true, storeId: true },
    }),
    prisma.product.findUnique({
      where: { id: input.productId },
      select: { id: true, sku: true, weightedAvgCost: true },
    }),
    prisma.systemSetting.upsert({
      where: { id: "GLOBAL" },
      update: {},
      create: {
        id: "GLOBAL",
        currencyCode: "INR",
        currencySymbol: "₹",
        adjustmentQtyThreshold: 25,
        adjustmentValueThreshold: 10000.0,
        issueQtyThreshold: 25,
        issueValueThreshold: 10000.0,
      },
    }),
  ]);

  if (!warehouse || !warehouse.isActive) {
    throw new InactiveEntityError("Selected warehouse is inactive or does not exist.");
  }
  if (!product) {
    throw new DomainConflictError("Product not found.");
  }

  const estimatedValue = input.quantity * Number(product.weightedAvgCost);
  const requiresAdminApproval =
    input.quantity > settings.adjustmentQtyThreshold ||
    estimatedValue > Number(settings.adjustmentValueThreshold);

  try {
    const createdAdj = await runStockTransaction(async (tx) => {
      const adjNumber = generateDocumentNumber("ADJ");
      const adj = await tx.stockAdjustment.create({
        data: {
          storeId: warehouse.storeId,
          adjNumber,
          warehouseId: input.warehouseId,
          productId: input.productId,
          type: input.type,
          quantity: input.quantity,
          estimatedValue,
          requiresAdminApproval,
          idempotencyKey: input.idempotencyKey,
          reason: input.reason,
          status: "PENDING",
          requestedById: actor.id,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "StockAdjustment",
          entityId: adj.id,
          action: "ADJUSTMENT_REQUESTED",
          actorId: actor.id,
          reason: `${adj.adjNumber} (${adj.type}, qty ${adj.quantity}): ${adj.reason}`,
          afterJson: {
            adjNumber: adj.adjNumber,
            requiresAdminApproval,
            estimatedValue,
          },
        },
      });

      return adj;
    });

    await notifyRoles(createdAdj.requiresAdminApproval ? ["ADMIN"] : ["INVENTORY_MANAGER", "ADMIN"], {
      storeId: warehouse.storeId,
      category: "INVENTORY",
      title: "Stock Adjustment Pending Approval",
      message: `${createdAdj.adjNumber} (${input.type}, qty ${input.quantity}) for ${product.sku} awaits approval.`,
      href: "/inventory",
      entityType: "StockAdjustment",
      entityId: createdAdj.id,
      eventKey: `adj-pending:${createdAdj.id}`,
      excludeUserId: actor.id,
    });

    return createdAdj;
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const dupe = await prisma.stockAdjustment.findFirst({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, adjNumber: true },
      });
      throw new DuplicateIdempotencyError(
        `Duplicate adjustment prevented: ${dupe?.adjNumber ?? ""} already exists.`,
        dupe?.id ?? "",
        dupe?.adjNumber ?? "",
      );
    }
    throw err;
  }
}

export async function resolveStockAdjustmentOp(
  actor: { id: string; role: Role; permissions?: Permission[]; storeId?: string | null },
  adjId: string,
  decision: "APPROVE" | "REJECT",
  rejectionReason?: string,
) {
  const adj = await prisma.stockAdjustment.findUnique({
    where: { id: adjId },
    include: {
      product: { select: { id: true, sku: true, weightedAvgCost: true } },
    },
  });

  if (!adj) {
    throw new DomainConflictError("Stock adjustment request not found.");
  }
  if (actor.storeId && adj.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store access denied for this stock adjustment.");
  }
  if (adj.status !== "PENDING") {
    throw new DomainConflictError(`Adjustment ${adj.adjNumber} is already ${adj.status}.`);
  }

  assertNotSelfApproval(adj.requestedById, actor.id);

  if (
    adj.requiresAdminApproval &&
    !hasPermission(actor.role, PERMISSIONS.ADJUSTMENT_APPROVE_HIGH, actor.permissions)
  ) {
    await prisma.auditLog.create({
      data: {
        entityType: "SECURITY",
        entityId: adj.id,
        action: "AUTH_DENIED",
        actorId: actor.id,
        reason: `Actor lacking ADJUSTMENT_APPROVE_HIGH attempted to resolve high-threshold adjustment ${adj.adjNumber}.`,
      },
    });
    throw new ForbiddenError(
      "High-threshold adjustment approval permission (ADJUSTMENT_APPROVE_HIGH) is required because this adjustment exceeds configured limits.",
    );
  }

  if (
    !adj.requiresAdminApproval &&
    !hasPermission(actor.role, PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL, actor.permissions)
  ) {
    await prisma.auditLog.create({
      data: {
        entityType: "SECURITY",
        entityId: adj.id,
        action: "AUTH_DENIED",
        actorId: actor.id,
        reason: `Actor lacking ADJUSTMENT_APPROVE_NORMAL attempted to resolve adjustment ${adj.adjNumber}.`,
      },
    });
    throw new ForbiddenError(
      "Normal adjustment approval permission (ADJUSTMENT_APPROVE_NORMAL) is required.",
    );
  }

  if (decision === "REJECT") {
    const rejectedAdj = await runStockTransaction(async (tx) => {
      const guard = await tx.stockAdjustment.updateMany({
        where: { id: adjId, status: "PENDING" },
        data: {
          status: "REJECTED",
          approvedById: actor.id,
          resolvedAt: new Date(),
          rejectionReason: rejectionReason ?? "Rejected by approver",
        },
      });
      if (guard.count === 0) {
        throw new DomainConflictError("Adjustment status changed concurrently.");
      }

      await tx.auditLog.create({
        data: {
          entityType: "StockAdjustment",
          entityId: adj.id,
          action: "ADJUSTMENT_REJECTED",
          actorId: actor.id,
          reason: rejectionReason ?? "Rejected by approver",
        },
      });

      return tx.stockAdjustment.findUniqueOrThrow({ where: { id: adj.id } });
    });

    await notifyUsersByIds([adj.requestedById], {
      category: "INVENTORY",
      title: "Stock Adjustment Rejected",
      message: `${adj.adjNumber} (${adj.product.sku}) was rejected.`,
      href: "/inventory",
      entityType: "StockAdjustment",
      entityId: adj.id,
      eventKey: `adj-rejected:${adj.id}`,
    });

    return rejectedAdj;
  }

  const movementMap: Record<AdjustmentType, { type: StockMovementType; delta: number }> = {
    ADJUSTMENT_IN: { type: "ADJUSTMENT_IN", delta: adj.quantity },
    ADJUSTMENT_OUT: { type: "ADJUSTMENT_OUT", delta: -adj.quantity },
    DAMAGED: { type: "DAMAGED_OUT", delta: -adj.quantity },
    LOST: { type: "LOST_OUT", delta: -adj.quantity },
  };
  const mapping = movementMap[adj.type];

  const approvedAdj = await runStockTransaction(async (tx) => {
    const guard = await tx.stockAdjustment.updateMany({
      where: { id: adjId, status: "PENDING" },
      data: {
        status: "APPROVED",
        approvedById: actor.id,
        resolvedAt: new Date(),
      },
    });
    if (guard.count === 0) {
      throw new DomainConflictError("Adjustment was already resolved concurrently.");
    }

    await applyStockMovements(tx, [
      {
        productId: adj.productId,
        warehouseId: adj.warehouseId,
        type: mapping.type,
        quantityDelta: mapping.delta,
        unitCost: adj.product.weightedAvgCost,
        referenceDocType: "ADJUSTMENT",
        referenceDocId: adj.id,
        referenceCode: adj.adjNumber,
        reason: adj.reason,
        performedById: adj.requestedById,
        approvedById: actor.id,
      },
    ]);

    await tx.auditLog.create({
      data: {
        entityType: "StockAdjustment",
        entityId: adj.id,
        action: "ADJUSTMENT_APPROVED",
        actorId: actor.id,
        reason: `Approved ${adj.adjNumber} (${mapping.type}, delta ${mapping.delta})`,
      },
    });

    return tx.stockAdjustment.findUniqueOrThrow({ where: { id: adj.id } });
  });

  await notifyUsersByIds([adj.requestedById], {
    category: "INVENTORY",
    title: "Stock Adjustment Approved",
    message: `${adj.adjNumber} (${adj.product.sku}, ${adj.type}) was approved.`,
    href: "/inventory",
    entityType: "StockAdjustment",
    entityId: adj.id,
    eventKey: `adj-approved:${adj.id}`,
  });

  if (mapping.delta < 0) {
    await checkAndNotifyLowStock([adj.productId]);
  }

  return approvedAdj;
}
