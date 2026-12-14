import { randomUUID } from "node:crypto";
import { Prisma, type ReferenceDocType, type StockMovementType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const TRANSIENT_PRISMA_CODES = new Set([
  "P1001", // Can't reach database server
  "P1008", // Operations timed out
  "P1017", // Server closed connection
  "P2024", // Timed out fetching connection from pool
  "P2028", // Transaction API error (timeout / unable to start in maxWait)
  "P2034", // Transaction failed due to write conflict / deadlock
]);

const RETRYABLE_DOC_NUMBER_FIELDS = [
  "returnNumber",
  "issueNumber",
  "adjNumber",
  "movementNumber",
  "prNumber",
  "poNumber",
  "grnNumber",
  "transferNumber",
] as const;

export interface StockTxOptions {
  maxWait?: number;
  timeout?: number;
  maxAttempts?: number;
  runTx?: <R>(
    cb: (tx: Prisma.TransactionClient) => Promise<R>,
    txOpts: { maxWait: number; timeout: number },
  ) => Promise<R>;
}

export function isTransientTransactionError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (TRANSIENT_PRISMA_CODES.has(error.code)) {
      return true;
    }
    const msg = error.message.toLowerCase();
    return msg.includes("40001") || msg.includes("40p01") || msg.includes("deadlock");
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("transaction already closed") ||
      msg.includes("unable to start a transaction in the given time") ||
      msg.includes("timed out fetching a new connection from the connection pool")
    );
  }
  return false;
}

function isRetryableDocNumberCollision(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const target = Array.isArray(error.meta?.target)
    ? error.meta.target.map(String)
    : [String(error.meta?.target ?? "")];
  return RETRYABLE_DOC_NUMBER_FIELDS.some((field) =>
    target.some((entry) => entry.includes(field)),
  );
}

/**
 * Executes an interactive Prisma transaction with generous Serverless/Neon latency
 * timeouts and bounded pre-commit retry strictly for transient pooler/transaction
 * start errors or generated document-number collisions. Domain, validation, RBAC,
 * insufficient stock, and idempotency errors fail immediately without retry.
 */
export async function runStockTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: StockTxOptions,
): Promise<T> {
  const maxWait = options?.maxWait ?? 10_000;
  const timeout = options?.timeout ?? 20_000;
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  const executeTx =
    options?.runTx ??
    (<R>(cb: (tx: Prisma.TransactionClient) => Promise<R>, txOpts: { maxWait: number; timeout: number }) =>
      prisma.$transaction(cb, txOpts));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await executeTx(fn, { maxWait, timeout });
    } catch (error) {
      lastError = error;
      const retryable =
        attempt < maxAttempts &&
        (isTransientTransactionError(error) || isRetryableDocNumberCollision(error));
      if (!retryable) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 75));
    }
  }
  throw lastError;
}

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

  const uniqueWhIds = Array.from(new Set(sortedPairs.map((p) => p.warehouseId)));
  const whRows = await tx.warehouse.findMany({
    where: { id: { in: uniqueWhIds } },
    select: { id: true, storeId: true },
  });
  const whStoreMap = new Map(whRows.map((w) => [w.id, w.storeId]));

  // 2. Ensure missing rows exist safely under concurrency, then acquire FOR UPDATE locks
  const balanceMap = new Map<string, { id: string; quantityOnHand: number }>();

  for (const pair of sortedPairs) {
    const newId = randomUUID();
    const pairStoreId = whStoreMap.get(pair.warehouseId) ?? null;
    await tx.$executeRaw`
      INSERT INTO "StockBalance" ("id", "storeId", "productId", "warehouseId", "quantityOnHand", "updatedAt")
      VALUES (${newId}, ${pairStoreId}, ${pair.productId}, ${pair.warehouseId}, 0, NOW())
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
    const movementStoreId = whStoreMap.get(entry.warehouseId);
    if (!movementStoreId) {
      throw new DomainConflictError(`Warehouse ${entry.warehouseId} is missing storeId.`);
    }
    const movement = await tx.stockMovement.create({
      data: {
        storeId: movementStoreId,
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
