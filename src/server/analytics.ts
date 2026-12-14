import type { StockMovementType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const INBOUND_TYPES = new Set<StockMovementType>([
  "OPENING_STOCK",
  "GRN_IN",
  "RETURN_IN",
  "ADJUSTMENT_IN",
  "TRANSFER_IN",
]);

const OUTBOUND_TYPES = new Set<StockMovementType>([
  "ISSUE_OUT",
  "ADJUSTMENT_OUT",
  "DAMAGED_OUT",
  "LOST_OUT",
  "TRANSFER_OUT",
]);

export interface DashboardAnalyticsPayload {
  movementTrend: Array<{
    date: string;
    inboundUnits: number;
    outboundUnits: number;
    txCount: number;
  }>;
  categoryValuation: Array<{
    category: string;
    onHandQty: number;
    valuationInr: number;
  }>;
  turnoverOverall: {
    issuedUnits30d: number;
    currentOnHandUnits: number;
    turnoverRatio30d: number;
  };
  fastMovingProducts: Array<{
    id: string;
    sku: string;
    name: string;
    issuedUnits30d: number;
    currentOnHand: number;
    turnoverRatio: number;
  }>;
  slowMovingProducts: Array<{
    id: string;
    sku: string;
    name: string;
    issuedUnits30d: number;
    currentOnHand: number;
    turnoverRatio: number;
  }>;
  lowStockItems: Array<{
    id: string;
    sku: string;
    name: string;
    currentOnHand: number;
    minStockLevel: number;
    reorderQty: number;
  }>;
  recentMovements: Array<{
    id: string;
    productSku: string;
    productName: string;
    warehouseCode: string;
    type: StockMovementType;
    quantityDelta: number;
    resultingStock: number;
    referenceCode: string | null;
    performedByName: string;
    createdAt: string;
  }>;
}

/**
 * Aggregates live operational inventory analytics strictly from Neon PostgreSQL.
 * Never fabricates stock movement trends, turnover ratios, or product velocity.
 */
export async function getDashboardAnalytics(
  storeId?: string | null,
): Promise<DashboardAnalyticsPayload> {
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const storeFilter = storeId ? { storeId } : {};

  const [movements30d, recentRaw, products] = await Promise.all([
    prisma.stockMovement.findMany({
      where: { ...storeFilter, createdAt: { gte: since30d } },
      select: {
        productId: true,
        type: true,
        quantityDelta: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.stockMovement.findMany({
      where: storeFilter,
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        type: true,
        quantityDelta: true,
        resultingStock: true,
        referenceCode: true,
        createdAt: true,
        product: { select: { sku: true, name: true } },
        warehouse: { select: { code: true } },
        performedBy: { select: { name: true } },
      },
    }),
    prisma.product.findMany({
      where: { ...storeFilter, status: "ACTIVE" },
      select: {
        id: true,
        sku: true,
        name: true,
        minStockLevel: true,
        reorderQty: true,
        weightedAvgCost: true,
        category: { select: { name: true } },
        stockBalances: { select: { quantityOnHand: true } },
      },
    }),
  ]);

  // 1. Daily Inbound vs Outbound movement trend (only days/events actually recorded)
  const dayBuckets = new Map<
    string,
    { inboundUnits: number; outboundUnits: number; txCount: number }
  >();
  const issuedByProduct30d = new Map<string, number>();

  for (const m of movements30d) {
    const dayKey = m.createdAt.toISOString().slice(0, 10);
    const bucket = dayBuckets.get(dayKey) ?? {
      inboundUnits: 0,
      outboundUnits: 0,
      txCount: 0,
    };
    const absQty = Math.abs(m.quantityDelta);
    if (INBOUND_TYPES.has(m.type)) {
      bucket.inboundUnits += absQty;
    } else if (OUTBOUND_TYPES.has(m.type)) {
      bucket.outboundUnits += absQty;
    }
    bucket.txCount += 1;
    dayBuckets.set(dayKey, bucket);

    if (m.type === "ISSUE_OUT") {
      issuedByProduct30d.set(
        m.productId,
        (issuedByProduct30d.get(m.productId) ?? 0) + absQty,
      );
    }
  }

  const movementTrend = Array.from(dayBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, vals]) => ({
      date: date.slice(5),
      ...vals,
    }));

  // 2. Category valuation, velocity (30d ISSUE_OUT), turnover, and low stock
  const categoryMap = new Map<string, { onHandQty: number; valuationInr: number }>();
  const velocityRows: Array<{
    id: string;
    sku: string;
    name: string;
    issuedUnits30d: number;
    currentOnHand: number;
    turnoverRatio: number;
  }> = [];
  const lowStockItems: DashboardAnalyticsPayload["lowStockItems"] = [];

  let totalIssued30d = 0;
  let totalOnHand = 0;

  for (const p of products) {
    const onHand = p.stockBalances.reduce((sum, b) => sum + b.quantityOnHand, 0);
    const val = onHand * Number(p.weightedAvgCost);
    const issued = issuedByProduct30d.get(p.id) ?? 0;

    totalOnHand += onHand;
    totalIssued30d += issued;

    const catEntry = categoryMap.get(p.category.name) ?? {
      onHandQty: 0,
      valuationInr: 0,
    };
    catEntry.onHandQty += onHand;
    catEntry.valuationInr += val;
    categoryMap.set(p.category.name, catEntry);

    const turnoverRatio =
      onHand > 0 ? Number((issued / onHand).toFixed(2)) : issued > 0 ? issued : 0;

    velocityRows.push({
      id: p.id,
      sku: p.sku,
      name: p.name,
      issuedUnits30d: issued,
      currentOnHand: onHand,
      turnoverRatio,
    });

    if (onHand <= p.minStockLevel) {
      lowStockItems.push({
        id: p.id,
        sku: p.sku,
        name: p.name,
        currentOnHand: onHand,
        minStockLevel: p.minStockLevel,
        reorderQty: p.reorderQty,
      });
    }
  }

  const categoryValuation = Array.from(categoryMap.entries())
    .map(([category, vals]) => ({
      category,
      onHandQty: vals.onHandQty,
      valuationInr: Number(vals.valuationInr.toFixed(2)),
    }))
    .sort((a, b) => b.valuationInr - a.valuationInr);

  const fastMovingProducts = velocityRows
    .filter((v) => v.issuedUnits30d > 0)
    .sort((a, b) => b.issuedUnits30d - a.issuedUnits30d || b.turnoverRatio - a.turnoverRatio)
    .slice(0, 5);

  const slowMovingProducts = [...velocityRows]
    .filter((v) => v.currentOnHand > 0)
    .sort((a, b) => a.issuedUnits30d - b.issuedUnits30d || b.currentOnHand - a.currentOnHand)
    .slice(0, 5);

  lowStockItems.sort(
    (a, b) => a.currentOnHand - a.minStockLevel - (b.currentOnHand - b.minStockLevel),
  );

  const turnoverOverall = {
    issuedUnits30d: totalIssued30d,
    currentOnHandUnits: totalOnHand,
    turnoverRatio30d:
      totalOnHand > 0 ? Number((totalIssued30d / totalOnHand).toFixed(3)) : 0,
  };

  return {
    movementTrend,
    categoryValuation,
    turnoverOverall,
    fastMovingProducts,
    slowMovingProducts,
    lowStockItems: lowStockItems.slice(0, 8),
    recentMovements: recentRaw.map((m) => ({
      id: m.id,
      productSku: m.product.sku,
      productName: m.product.name,
      warehouseCode: m.warehouse.code,
      type: m.type,
      quantityDelta: m.quantityDelta,
      resultingStock: m.resultingStock,
      referenceCode: m.referenceCode,
      performedByName: m.performedBy.name,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}
