import { prisma } from "@/lib/prisma";

export interface ReconciliationDiscrepancy {
  productId: string;
  sku: string;
  productName: string;
  warehouseId: string;
  warehouseCode: string;
  balanceQty: number;
  ledgerSumQty: number;
  variance: number;
}

export interface ReconciliationSummary {
  checkedAt: string;
  totalBalancePairs: number;
  matchedPairs: number;
  discrepancyCount: number;
  discrepancies: ReconciliationDiscrepancy[];
  totalOnHandUnits: number;
  totalLedgerSumUnits: number;
  totalInTransitUnits: number;
  totalTransitLossUnits: number;
  movementTypeBreakdown: Record<string, { count: number; netDelta: number; auditQtySum: number }>;
  isReconciled: boolean;
}

/**
 * Verifies the exact ledger invariant across all StockMovement types:
 * SUM(StockMovement.quantityDelta) === StockBalance.quantityOnHand
 * for every (productId, warehouseId), plus active in-transit & transit-loss totals.
 */
export async function runStockReconciliation(
  storeId?: string | null,
): Promise<ReconciliationSummary> {
  const storeFilter = storeId ? { storeId } : {};
  return prisma.$transaction(
    async (tx) => {
      const [balances, groupedMovements, typeGroups, inTransitItems, transitLossAgg] =
        await Promise.all([
          tx.stockBalance.findMany({
            where: storeFilter,
            select: {
              productId: true,
              warehouseId: true,
              quantityOnHand: true,
              product: { select: { sku: true, name: true } },
              warehouse: { select: { code: true } },
            },
          }),
          tx.stockMovement.groupBy({
            where: storeFilter,
            by: ["productId", "warehouseId"],
            _sum: { quantityDelta: true },
          }),
          tx.stockMovement.groupBy({
            where: storeFilter,
            by: ["type"],
            _count: { _all: true },
            _sum: { quantityDelta: true, auditQty: true },
          }),
          tx.stockTransferItem.findMany({
            where: {
              transfer: {
                status: "DISPATCHED",
                ...(storeId ? { storeId } : {}),
              },
            },
            select: {
              dispatchedQty: true,
              receivedQty: true,
              transitLossQty: true,
            },
          }),
          tx.stockTransferItem.aggregate({
            where: storeId ? { transfer: { storeId } } : undefined,
            _sum: { transitLossQty: true },
          }),
        ]);

      const ledgerMap = new Map<string, number>();
      let totalLedgerSumUnits = 0;

      for (const grp of groupedMovements) {
        const sum = Number(grp._sum.quantityDelta ?? 0);
        ledgerMap.set(`${grp.warehouseId}::${grp.productId}`, sum);
        totalLedgerSumUnits += sum;
      }

      const discrepancies: ReconciliationDiscrepancy[] = [];
      const seenKeys = new Set<string>();
      let totalOnHandUnits = 0;

      for (const bal of balances) {
        const key = `${bal.warehouseId}::${bal.productId}`;
        seenKeys.add(key);
        const ledgerSumQty = ledgerMap.get(key) ?? 0;
        const balanceQty = Number(bal.quantityOnHand);
        totalOnHandUnits += balanceQty;

        if (balanceQty !== ledgerSumQty) {
          discrepancies.push({
            productId: bal.productId,
            sku: bal.product.sku,
            productName: bal.product.name,
            warehouseId: bal.warehouseId,
            warehouseCode: bal.warehouse.code,
            balanceQty,
            ledgerSumQty,
            variance: balanceQty - ledgerSumQty,
          });
        }
      }

      // Catch any movement pair that exists in ledger with non-zero sum but missing StockBalance
      for (const grp of groupedMovements) {
        const key = `${grp.warehouseId}::${grp.productId}`;
        if (!seenKeys.has(key)) {
          const ledgerSumQty = Number(grp._sum.quantityDelta ?? 0);
          if (ledgerSumQty !== 0) {
            const [prod, wh] = await Promise.all([
              tx.product.findUnique({
                where: { id: grp.productId },
                select: { sku: true, name: true },
              }),
              tx.warehouse.findUnique({
                where: { id: grp.warehouseId },
                select: { code: true },
              }),
            ]);
            discrepancies.push({
              productId: grp.productId,
              sku: prod?.sku ?? grp.productId,
              productName: prod?.name ?? "Unknown Product",
              warehouseId: grp.warehouseId,
              warehouseCode: wh?.code ?? grp.warehouseId,
              balanceQty: 0,
              ledgerSumQty,
              variance: -ledgerSumQty,
            });
          }
        }
      }

      let totalInTransitUnits = 0;
      for (const item of inTransitItems) {
        totalInTransitUnits += Math.max(
          0,
          item.dispatchedQty - item.receivedQty - item.transitLossQty,
        );
      }

      const movementTypeBreakdown: Record<
        string,
        { count: number; netDelta: number; auditQtySum: number }
      > = {};
      for (const tg of typeGroups) {
        movementTypeBreakdown[tg.type] = {
          count: tg._count._all,
          netDelta: Number(tg._sum.quantityDelta ?? 0),
          auditQtySum: Number(tg._sum.auditQty ?? 0),
        };
      }

      const totalBalancePairs = Math.max(balances.length, groupedMovements.length);
      const matchedPairs = Math.max(0, totalBalancePairs - discrepancies.length);

      return {
        checkedAt: new Date().toISOString(),
        totalBalancePairs,
        matchedPairs,
        discrepancyCount: discrepancies.length,
        discrepancies,
        totalOnHandUnits,
        totalLedgerSumUnits,
        totalInTransitUnits,
        totalTransitLossUnits: Number(transitLossAgg._sum.transitLossQty ?? 0),
        movementTypeBreakdown,
        isReconciled: discrepancies.length === 0 && totalOnHandUnits === totalLedgerSumUnits,
      };
    },
    { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 20_000 },
  );
}
