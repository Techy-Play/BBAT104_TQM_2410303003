import { randomUUID } from "node:crypto";
import type { Prisma, ReferenceDocType, StockMovementType } from "@prisma/client";

export class InsufficientStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InsufficientStockError";
  }
}

export class InactiveEntityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InactiveEntityError";
  }
}

export class DuplicateIdempotencyError extends Error {
  readonly existingId: string;
  readonly existingCode: string;

  constructor(message: string, existingId: string, existingCode: string) {
    super(message);
    this.name = "DuplicateIdempotencyError";
    this.existingId = existingId;
    this.existingCode = existingCode;
  }
}

export class DomainConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainConflictError";
  }
}

export interface StockMovementEntry {
  productId: string;
  warehouseId: string;
  locationId?: string | null;
  type: StockMovementType;
  quantityDelta: number;
  auditQty?: number | null;
  unitCost: number | Prisma.Decimal;
  referenceDocType: ReferenceDocType;
  referenceDocId: string;
  referenceCode: string;
  reason: string;
  batchNumber?: string | null;
  expiryDate?: Date | null;
  performedById: string;
  approvedById?: string | null;
}

export interface AppliedMovementResult {
  movementId: string;
  movementNumber: string;
  productId: string;
  warehouseId: string;
  previousStock: number;
  resultingStock: number;
  quantityDelta: number;
}

function makeKey(warehouseId: string, productId: string): string {
  return `${warehouseId}::${productId}`;
}

export function generateDocumentNumber(prefix: string): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = randomUUID().slice(0, 6).toUpperCase();
  return `${prefix}-${y}${m}${d}-${rand}`;
}

/**
 * Atomically ensures missing StockBalance rows exist (ON CONFLICT DO NOTHING),
 * acquires row locks in deterministic (warehouseId, productId) order via
 * parameterized SELECT ... FOR UPDATE, enforces non-negative stock, updates
 * StockBalance, and appends immutable StockMovement records in the same tx.
 */
export async function applyStockMovements(
  tx: Prisma.TransactionClient,
  entries: StockMovementEntry[],
): Promise<AppliedMovementResult[]> {
  if (entries.length === 0) {
    return [];
  }

  // 1. Deterministic lock ordering by (warehouseId, productId) to prevent deadlocks
  const uniquePairs = new Map<string, { warehouseId: string; productId: string }>();
  for (const entry of entries) {
    const k = makeKey(entry.warehouseId, entry.productId);
    if (!uniquePairs.has(k)) {
      uniquePairs.set(k, { warehouseId: entry.warehouseId, productId: entry.productId });
    }
  }

  const sortedPairs = Array.from(uniquePairs.values()).sort((a, b) => {
    const whCmp = a.warehouseId.localeCompare(b.warehouseId);
    return whCmp !== 0 ? whCmp : a.productId.localeCompare(b.productId);
  });

  // 2. Ensure missing rows exist safely under concurrency, then acquire FOR UPDATE locks
  const balanceMap = new Map<string, { id: string; quantityOnHand: number }>();

  for (const pair of sortedPairs) {
    const newId = randomUUID();
    await tx.$executeRaw`
      INSERT INTO "StockBalance" ("id", "productId", "warehouseId", "quantityOnHand", "updatedAt")
      VALUES (${newId}, ${pair.productId}, ${pair.warehouseId}, 0, NOW())
      ON CONFLICT ("productId", "warehouseId") DO NOTHING
    `;

    const lockedRows = await tx.$queryRaw<Array<{ id: string; quantityOnHand: number }>>`
      SELECT "id", "quantityOnHand"
      FROM "StockBalance"
      WHERE "productId" = ${pair.productId} AND "warehouseId" = ${pair.warehouseId}
      FOR UPDATE
    `;

    const row = lockedRows[0];
    if (!row) {
      throw new Error(
        `Failed to lock StockBalance for product ${pair.productId} in warehouse ${pair.warehouseId}.`,
      );
    }

    balanceMap.set(makeKey(pair.warehouseId, pair.productId), {
      id: row.id,
      quantityOnHand: Number(row.quantityOnHand),
    });
  }

  // 3. Apply updates sequentially against locked balances + write immutable movements
  const results: AppliedMovementResult[] = [];

  for (const entry of entries) {
    if (entry.type === "TRANSIT_LOSS" && entry.quantityDelta !== 0) {
      throw new DomainConflictError(
        "TRANSIT_LOSS ledger entries must have quantityDelta = 0 and store loss units in auditQty.",
      );
    }

    const k = makeKey(entry.warehouseId, entry.productId);
    const current = balanceMap.get(k);
    if (!current) {
      throw new Error(`Missing locked balance for ${k}`);
    }

    const previousStock = current.quantityOnHand;
    const resultingStock = previousStock + entry.quantityDelta;

    if (resultingStock < 0) {
      throw new InsufficientStockError(
        `Insufficient stock for product ${entry.productId} in warehouse ${entry.warehouseId}: available ${previousStock}, requested change ${entry.quantityDelta}.`,
      );
    }

    if (entry.quantityDelta !== 0) {
      await tx.stockBalance.update({
        where: { id: current.id },
        data: { quantityOnHand: resultingStock },
      });
      current.quantityOnHand = resultingStock;
    }

    const movementNumber = generateDocumentNumber("MOV");
    const movement = await tx.stockMovement.create({
      data: {
        movementNumber,
        productId: entry.productId,
        warehouseId: entry.warehouseId,
        locationId: entry.locationId ?? null,
        type: entry.type,
        quantityDelta: entry.quantityDelta,
        auditQty: entry.auditQty ?? null,
        previousStock,
        resultingStock,
        unitCost: entry.unitCost,
        referenceDocType: entry.referenceDocType,
        referenceDocId: entry.referenceDocId,
        referenceCode: entry.referenceCode,
        reason: entry.reason,
        batchNumber: entry.batchNumber ?? null,
        expiryDate: entry.expiryDate ?? null,
        performedById: entry.performedById,
        approvedById: entry.approvedById ?? null,
      },
      select: {
        id: true,
        movementNumber: true,
      },
    });

    results.push({
      movementId: movement.id,
      movementNumber: movement.movementNumber,
      productId: entry.productId,
      warehouseId: entry.warehouseId,
      previousStock,
      resultingStock,
      quantityDelta: entry.quantityDelta,
    });
  }

  return results;
}
