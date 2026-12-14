import { Prisma } from "@prisma/client";
import type { CellValue } from "@/lib/export-utils";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";

export type ReportType =
  | "stock"
  | "valuation"
  | "movements"
  | "low_stock"
  | "purchases"
  | "sales"
  | "user_activity";

export interface ReportFilters {
  type: ReportType;
  storeId?: string | null;
  warehouseId?: string;
  categoryId?: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  fullExport?: boolean;
}

export interface GeneratedReport {
  type: ReportType;
  title: string;
  subtitle: string;
  columns: string[];
  rows: CellValue[][];
  summary: Record<string, string | number>;
  totalAvailable: number;
  rowLimit: number;
  isTruncated: boolean;
  dbMs: number;
}

const PREVIEW_ROW_LIMIT = 500;
const FULL_EXPORT_ROW_LIMIT = 10000;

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
  const settings = await getStoreSettings(filters.storeId);
  const sym = settings?.currencySymbol ?? "₹";
  const generatedStamp = new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC";
  const dateFilter = buildDateRangeFilter(filters.dateFrom, filters.dateTo);
  const queryTerm = filters.q?.trim().toLowerCase() ?? "";
  const rowLimit = filters.fullExport ? FULL_EXPORT_ROW_LIMIT : PREVIEW_ROW_LIMIT;
  const storeFilter = filters.storeId ? { storeId: filters.storeId } : {};

  const t0 = performance.now();

  if (filters.type === "stock") {
    const stockWhere: Prisma.StockBalanceWhereInput = {
      ...storeFilter,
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
    };
    const [balances, totalAvailable] = await Promise.all([
      prisma.stockBalance.findMany({
        where: stockWhere,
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
        take: rowLimit,
      }),
      prisma.stockBalance.count({ where: stockWhere }),
    ]);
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
        "Matching Total": totalAvailable,
        "Total Units": totalUnits,
        "Low / Zero Lines": lowCount,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > rows.length,
      dbMs,
    };
  }

  if (filters.type === "valuation") {
    const valWhere: Prisma.ProductWhereInput = {
      ...storeFilter,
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
    };
    const [products, totalAvailable, inTransitItems] = await Promise.all([
      prisma.product.findMany({
        where: valWhere,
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
        take: rowLimit,
      }),
      prisma.product.count({ where: valWhere }),
      prisma.stockTransferItem.findMany({
        where: {
          transfer: {
            status: "DISPATCHED",
            ...storeFilter,
          },
        },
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
        "Matching Total": totalAvailable,
        "On-Hand Valuation": `${sym}${totalOnHandVal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
        "In-Transit Valuation": `${sym}${totalInTransitVal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > rows.length,
      dbMs,
    };
  }

  if (filters.type === "movements") {
    const movWhere: Prisma.StockMovementWhereInput = {
      ...storeFilter,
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
    };
    const [movements, totalAvailable] = await Promise.all([
      prisma.stockMovement.findMany({
        where: movWhere,
        include: {
          product: { select: { sku: true, name: true } },
          warehouse: { select: { code: true } },
          performedBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: rowLimit,
      }),
      prisma.stockMovement.count({ where: movWhere }),
    ]);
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
        "Matching Total": totalAvailable,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > rows.length,
      dbMs,
    };
  }

  if (filters.type === "low_stock") {
    const products = await prisma.product.findMany({
      where: {
        ...storeFilter,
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

    const totalAvailable = rows.length;
    const slicedRows = rows.slice(0, rowLimit);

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
      rows: slicedRows,
      summary: {
        "Items Below Min": totalAvailable,
        "Showing Rows": slicedRows.length,
        "Total Unit Deficit": totalDeficit,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > slicedRows.length,
      dbMs,
    };
  }

  if (filters.type === "purchases") {
    const poWhere: Prisma.PurchaseOrderWhereInput = {
      ...storeFilter,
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
    };
    const [pos, totalAvailable] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where: poWhere,
        include: {
          supplier: { select: { code: true, name: true } },
          warehouse: { select: { code: true } },
          createdBy: { select: { name: true } },
          approvedBy: { select: { name: true } },
          items: { select: { orderedQty: true, receivedAcceptedQty: true } },
          goodsReceipts: { select: { id: true } },
        },
        orderBy: { createdAt: "desc" },
        take: rowLimit,
      }),
      prisma.purchaseOrder.count({ where: poWhere }),
    ]);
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
        "Matching Total": totalAvailable,
        "Cumulative PO Value": `${sym}${totalValue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > rows.length,
      dbMs,
    };
  }

  if (filters.type === "sales") {
    const posWhere: Prisma.PosSaleWhereInput = {
      ...storeFilter,
      warehouseId: filters.warehouseId || undefined,
      createdAt: dateFilter,
      ...(queryTerm
        ? {
            OR: [
              { saleNumber: { contains: queryTerm, mode: "insensitive" } },
              { invoiceNumber: { contains: queryTerm, mode: "insensitive" } },
              { customerName: { contains: queryTerm, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const orderWhere: Prisma.CustomerOrderWhereInput = {
      ...storeFilter,
      warehouseId: filters.warehouseId || undefined,
      createdAt: dateFilter,
      ...(queryTerm
        ? {
            OR: [
              { orderNumber: { contains: queryTerm, mode: "insensitive" } },
              { invoiceNumber: { contains: queryTerm, mode: "insensitive" } },
              { customer: { name: { contains: queryTerm, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [posSales, posCount, custOrders, orderCount] = await Promise.all([
      prisma.posSale.findMany({
        where: posWhere,
        orderBy: { createdAt: "desc" },
        take: rowLimit,
        select: {
          saleNumber: true,
          invoiceNumber: true,
          customerName: true,
          paymentMethod: true,
          totalAmount: true,
          createdAt: true,
          warehouse: { select: { code: true } },
          cashier: { select: { name: true } },
        },
      }),
      prisma.posSale.count({ where: posWhere }),
      prisma.customerOrder.findMany({
        where: orderWhere,
        orderBy: { createdAt: "desc" },
        take: rowLimit,
        select: {
          orderNumber: true,
          invoiceNumber: true,
          status: true,
          totalAmount: true,
          createdAt: true,
          warehouse: { select: { code: true } },
          customer: { select: { name: true } },
          approvedBy: { select: { name: true } },
        },
      }),
      prisma.customerOrder.count({ where: orderWhere }),
    ]);
    const dbMs = Number((performance.now() - t0).toFixed(2));

    const combined = [
      ...posSales.map((s) => ({
        ts: s.createdAt.getTime(),
        amount: Number(s.totalAmount),
        row: [
          "POS_RETAIL",
          s.saleNumber,
          s.invoiceNumber,
          s.customerName,
          s.warehouse.code,
          "COMPLETED",
          s.paymentMethod,
          Number(s.totalAmount),
          s.cashier.name,
          s.createdAt.toISOString(),
        ] as CellValue[],
      })),
      ...custOrders.map((o) => ({
        ts: o.createdAt.getTime(),
        amount: o.status === "FULFILLED" ? Number(o.totalAmount) : 0,
        row: [
          "B2B_PORTAL",
          o.orderNumber,
          o.invoiceNumber,
          o.customer.name,
          o.warehouse.code,
          o.status,
          "B2B_ACCOUNT",
          Number(o.totalAmount),
          o.approvedBy?.name ?? "Pending Approval",
          o.createdAt.toISOString(),
        ] as CellValue[],
      })),
    ].sort((a, b) => b.ts - a.ts);

    const totalAvailable = posCount + orderCount;
    const sliced = combined.slice(0, rowLimit);
    const realizedRevenue = sliced.reduce((sum, item) => sum + item.amount, 0);

    return {
      type: "sales",
      title: `POS Retail & B2B Order Sales Report (${sym})`,
      subtitle: `Generated ${generatedStamp} • Unified retail billing & B2B portal sales ledger`,
      columns: [
        "Channel",
        "Document #",
        "Invoice #",
        "Customer / Client",
        "Warehouse",
        "Status",
        "Payment Mode",
        `Amount (${sym})`,
        "Processed By",
        "Created At",
      ],
      rows: sliced.map((s) => s.row),
      summary: {
        "POS Sales": posCount,
        "B2B Orders": orderCount,
        "Realized Sales Value": `${sym}${realizedRevenue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      },
      totalAvailable,
      rowLimit,
      isTruncated: totalAvailable > sliced.length,
      dbMs,
    };
  }

  // user_activity
  const auditWhere: Prisma.AuditLogWhereInput = {
    ...storeFilter,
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
  };
  const [logs, totalAvailable] = await Promise.all([
    prisma.auditLog.findMany({
      where: auditWhere,
      include: {
        actor: { select: { name: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      take: rowLimit,
    }),
    prisma.auditLog.count({ where: auditWhere }),
  ]);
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
      "Matching Total": totalAvailable,
    },
    totalAvailable,
    rowLimit,
    isTruncated: totalAvailable > rows.length,
    dbMs,
  };
}
