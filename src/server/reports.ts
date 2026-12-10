import { Prisma } from "@prisma/client";
import type { CellValue } from "@/lib/export-utils";
import { prisma } from "@/lib/prisma";

export type ReportType =
  | "stock"
  | "valuation"
  | "movements"
  | "low_stock"
  | "purchases"
  | "user_activity";

export interface ReportFilters {
  type: ReportType;
  warehouseId?: string;
  categoryId?: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
}

export interface GeneratedReport {
  type: ReportType;
  title: string;
  subtitle: string;
  columns: string[];
  rows: CellValue[][];
  summary: Record<string, string | number>;
  dbMs: number;
}

function buildDateRangeFilter(dateFrom?: string, dateTo?: string): Prisma.DateTimeFilter | undefined {
  if (!dateFrom && !dateTo) return undefined;
  const filter: Prisma.DateTimeFilter = {};
  if (dateFrom) {
    filter.gte = new Date(`${dateFrom}T00:00:00.000Z`);
  }
  if (dateTo) {
    filter.lte = new Date(`${dateTo}T23:59:59.999Z`);
  }
  return filter;
}

export async function generateReport(filters: ReportFilters): Promise<GeneratedReport> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "GLOBAL" } });
  const sym = settings?.currencySymbol ?? "₹";
  const generatedStamp = new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC";
  const dateFilter = buildDateRangeFilter(filters.dateFrom, filters.dateTo);
  const queryTerm = filters.q?.trim().toLowerCase() ?? "";

  const t0 = performance.now();

  if (filters.type === "stock") {
    const balances = await prisma.stockBalance.findMany({
      where: {
        warehouseId: filters.warehouseId || undefined,
        product: {
          categoryId: filters.categoryId || undefined,
          preferredSupplierId: filters.supplierId || undefined,
          ...(queryTerm
            ? {
                OR: [
                  { sku: { contains: queryTerm, mode: "insensitive" } },
                  { name: { contains: queryTerm, mode: "insensitive" } },
                ],
              }
            : {}),
        },
      },
      include: {
        warehouse: { select: { code: true, name: true } },
        product: {
          select: {
            sku: true,
            name: true,
            unit: true,
            minStockLevel: true,
            status: true,
            category: { select: { name: true } },
          },
        },
      },
      orderBy: [{ warehouse: { code: "asc" } }, { product: { sku: "asc" } }],
      take: 500,
    });
    const dbMs = Number((performance.now() - t0).toFixed(2));

    let totalUnits = 0;
    let lowCount = 0;
    const rows: CellValue[][] = balances.map((b) => {
      totalUnits += b.quantityOnHand;
      const state =
        b.quantityOnHand === 0
          ? "OUT_OF_STOCK"
          : b.quantityOnHand <= b.product.minStockLevel
            ? "LOW_STOCK"
            : "HEALTHY";
      if (state !== "HEALTHY") lowCount += 1;
      return [
        b.warehouse.code,
        b.product.sku,
        b.product.name,
        b.product.category.name,
        b.product.unit,
        b.quantityOnHand,
        b.product.minStockLevel,
        state,
        b.product.status,
      ];
    });

    return {
      type: "stock",
      title: "Warehouse Stock Position Report",
      subtitle: `Generated ${generatedStamp} • Real StockBalance ledger positions`,
      columns: [
        "Warehouse",
        "SKU",
        "Product Name",
        "Category",
        "Unit",
        "On-Hand Qty",
        "Min Stock",
        "Stock State",
        "Lifecycle Status",
      ],
      rows,
      summary: {
        "Balance Rows": rows.length,
        "Total Units": totalUnits,
        "Low / Zero Lines": lowCount,
      },
      dbMs,
    };
  }

  if (filters.type === "valuation") {
    const [products, inTransitItems] = await Promise.all([
      prisma.product.findMany({
        where: {
          categoryId: filters.categoryId || undefined,
          preferredSupplierId: filters.supplierId || undefined,
          ...(queryTerm
            ? {
                OR: [
                  { sku: { contains: queryTerm, mode: "insensitive" } },
                  { name: { contains: queryTerm, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          sku: true,
          name: true,
          weightedAvgCost: true,
          sellingPrice: true,
          status: true,
          category: { select: { name: true } },
          stockBalances: {
            where: filters.warehouseId ? { warehouseId: filters.warehouseId } : undefined,
            select: { quantityOnHand: true },
          },
        },
        orderBy: { sku: "asc" },
        take: 500,
      }),
      prisma.stockTransferItem.findMany({
        where: { transfer: { status: "DISPATCHED" } },
        select: {
          productId: true,
          dispatchedQty: true,
          receivedQty: true,
          transitLossQty: true,
        },
      }),
    ]);
    const dbMs = Number((performance.now() - t0).toFixed(2));

    const inTransitByProduct = new Map<string, number>();
    for (const item of inTransitItems) {
      const qty = Math.max(0, item.dispatchedQty - item.receivedQty - item.transitLossQty);
      inTransitByProduct.set(
        item.productId,
        (inTransitByProduct.get(item.productId) ?? 0) + qty,
      );
    }

    let totalOnHandVal = 0;
    let totalInTransitVal = 0;

    const rows: CellValue[][] = products.map((p) => {
      const onHand = p.stockBalances.reduce((s, b) => s + b.quantityOnHand, 0);
      const inTransit = filters.warehouseId ? 0 : (inTransitByProduct.get(p.id) ?? 0);
      const wac = Number(p.weightedAvgCost);
      const onHandVal = Number((onHand * wac).toFixed(2));
      const inTransitVal = Number((inTransit * wac).toFixed(2));
      totalOnHandVal += onHandVal;
      totalInTransitVal += inTransitVal;

      return [
        p.sku,
        p.name,
        p.category.name,
        Number(wac.toFixed(2)),
        onHand,
        onHandVal,
        inTransit,
        inTransitVal,
        p.status,
      ];
    });

    return {
      type: "valuation",
      title: `Inventory Valuation Report (Global WAC, ${sym})`,
      subtitle: `Generated ${generatedStamp} • Separate On-Hand and In-Transit valuations (DEC-14 / DEC-17)`,
      columns: [
        "SKU",
        "Product Name",
        "Category",
        `Global WAC (${sym})`,
        "On-Hand Qty",
        `On-Hand Value (${sym})`,
        "In-Transit Qty",
        `In-Transit Value (${sym})`,
        "Status",
      ],
      rows,
      summary: {
        SKUs: rows.length,
        "On-Hand Valuation": `${sym}${totalOnHandVal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
        "In-Transit Valuation": `${sym}${totalInTransitVal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      },
      dbMs,
    };
  }

  if (filters.type === "movements") {
    const movements = await prisma.stockMovement.findMany({
      where: {
        warehouseId: filters.warehouseId || undefined,
        createdAt: dateFilter,
        product: {
          categoryId: filters.categoryId || undefined,
          ...(queryTerm
            ? {
                OR: [
                  { sku: { contains: queryTerm, mode: "insensitive" } },
                  { name: { contains: queryTerm, mode: "insensitive" } },
                ],
              }
            : {}),
        },
      },
      include: {
        product: { select: { sku: true, name: true } },
        warehouse: { select: { code: true } },
        performedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const dbMs = Number((performance.now() - t0).toFixed(2));

    const rows: CellValue[][] = movements.map((m) => [
      m.createdAt.toISOString(),
      m.product.sku,
      m.product.name,
      m.warehouse.code,
      m.type,
      m.previousStock,
      m.quantityDelta,
      m.resultingStock,
      m.referenceCode ?? m.referenceDocType,
      m.performedBy.name,
      m.approvedBy?.name ?? "—",
      m.reason,
    ]);

    return {
      type: "movements",
      title: "Stock Movement Ledger Report",
      subtitle: `Generated ${generatedStamp} • Immutable StockMovement audit trail`,
      columns: [
        "Timestamp",
        "SKU",
        "Product",
        "Warehouse",
        "Movement Type",
        "Previous",
        "Delta",
        "Resulting",
        "Reference",
        "Performed By",
        "Approved By",
        "Reason",
      ],
      rows,
      summary: {
        "Ledger Entries": rows.length,
      },
      dbMs,
    };
  }

  if (filters.type === "low_stock") {
    const products = await prisma.product.findMany({
      where: {
        status: "ACTIVE",
        categoryId: filters.categoryId || undefined,
        preferredSupplierId: filters.supplierId || undefined,
        ...(queryTerm
          ? {
              OR: [
                { sku: { contains: queryTerm, mode: "insensitive" } },
                { name: { contains: queryTerm, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        category: { select: { name: true } },
        preferredSupplier: { select: { code: true, name: true } },
        stockBalances: {
          where: filters.warehouseId ? { warehouseId: filters.warehouseId } : undefined,
          select: { quantityOnHand: true },
        },
      },
      orderBy: { sku: "asc" },
    });
    const dbMs = Number((performance.now() - t0).toFixed(2));

    const rows: CellValue[][] = [];
    let totalDeficit = 0;
    for (const p of products) {
      const onHand = p.stockBalances.reduce((s, b) => s + b.quantityOnHand, 0);
      if (onHand <= p.minStockLevel) {
        const deficit = Math.max(0, p.minStockLevel - onHand);
        totalDeficit += deficit;
        rows.push([
          p.sku,
          p.name,
          p.category.name,
          onHand,
          p.minStockLevel,
          deficit,
          p.reorderQty,
          p.preferredSupplier ? `${p.preferredSupplier.code} — ${p.preferredSupplier.name}` : "Unassigned",
          Number(p.weightedAvgCost),
        ]);
      }
    }

    return {
      type: "low_stock",
      title: "Low-Stock & Reorder Replenishment Report",
      subtitle: `Generated ${generatedStamp} • Active SKUs at or below minimum threshold`,
      columns: [
        "SKU",
        "Product Name",
        "Category",
        "On-Hand",
        "Min Level",
        "Deficit",
        "Suggested Reorder",
        "Preferred Supplier",
        `Current WAC (${sym})`,
      ],
      rows,
      summary: {
        "Items Below Min": rows.length,
        "Total Unit Deficit": totalDeficit,
      },
      dbMs,
    };
  }

  if (filters.type === "purchases") {
    const pos = await prisma.purchaseOrder.findMany({
      where: {
        supplierId: filters.supplierId || undefined,
        warehouseId: filters.warehouseId || undefined,
        createdAt: dateFilter,
        ...(queryTerm
          ? {
              OR: [
                { poNumber: { contains: queryTerm, mode: "insensitive" } },
                { supplier: { name: { contains: queryTerm, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: {
        supplier: { select: { code: true, name: true } },
        warehouse: { select: { code: true } },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        items: { select: { orderedQty: true, receivedAcceptedQty: true } },
        goodsReceipts: { select: { id: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    const dbMs = Number((performance.now() - t0).toFixed(2));

    let totalValue = 0;
    const rows: CellValue[][] = pos.map((po) => {
      const ordered = po.items.reduce((s, it) => s + it.orderedQty, 0);
      const received = po.items.reduce((s, it) => s + it.receivedAcceptedQty, 0);
      const amt = Number(po.totalAmount);
      totalValue += amt;
      return [
        po.poNumber,
        `${po.supplier.code} — ${po.supplier.name}`,
        po.warehouse.code,
        po.status,
        ordered,
        received,
        po.goodsReceipts.length,
        amt,
        po.createdBy.name,
        po.approvedBy?.name ?? "Pending",
        po.createdAt.toISOString(),
      ];
    });

    return {
      type: "purchases",
      title: "Purchase Order & Fulfillment Report",
      subtitle: `Generated ${generatedStamp} • PO approvals, ordered vs. accepted GRN quantities`,
      columns: [
        "PO Number",
        "Supplier",
        "Warehouse",
        "Status",
        "Ordered Qty",
        "Accepted Qty",
        "GRNs",
        `Total (${sym})`,
        "Prepared By",
        "Approved By",
        "Created At",
      ],
      rows,
      summary: {
        "Purchase Orders": rows.length,
        "Cumulative PO Value": `${sym}${totalValue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      },
      dbMs,
    };
  }

  // user_activity
  const logs = await prisma.auditLog.findMany({
    where: {
      createdAt: dateFilter,
      ...(queryTerm
        ? {
            OR: [
              { action: { contains: queryTerm, mode: "insensitive" } },
              { entityType: { contains: queryTerm, mode: "insensitive" } },
              { reason: { contains: queryTerm, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      actor: { select: { name: true, role: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const dbMs = Number((performance.now() - t0).toFixed(2));

  const rows: CellValue[][] = logs.map((l) => [
    l.createdAt.toISOString(),
    l.actor?.name ?? "SYSTEM",
    l.actor?.role ?? "SYSTEM",
    l.action,
    l.entityType,
    l.entityId,
    l.reason ?? "—",
  ]);

  return {
    type: "user_activity",
    title: "User Activity & Security Audit Report",
    subtitle: `Generated ${generatedStamp} • Server-side AuditLog (excluding credentials/tokens)`,
    columns: [
      "Timestamp",
      "Actor",
      "Role",
      "Action",
      "Entity Type",
      "Entity ID",
      "Details / Reason",
    ],
    rows,
    summary: {
      "Audit Events": rows.length,
    },
    dbMs,
  };
}
