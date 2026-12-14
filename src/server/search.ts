import { Prisma } from "@prisma/client";
import { extractPostgresPlanSummary } from "@/lib/explain-plan";
import { prisma } from "@/lib/prisma";

export interface ProductSearchParams {
  storeId?: string | null;
  q?: string;
  categoryId?: string;
  supplierId?: string;
  warehouseId?: string;
  status?: "ALL" | "ACTIVE" | "INACTIVE" | "DISCONTINUED";
  stockStatus?: "ALL" | "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
  sortBy?: "name" | "quantity" | "costPrice" | "sellingPrice" | "createdAt" | "updatedAt";
  sortOrder?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

const SORT_EXPRESSION_MAP: Record<
  NonNullable<ProductSearchParams["sortBy"]>,
  string
> = {
  name: `p."name"`,
  quantity: `total_on_hand`,
  costPrice: `p."weightedAvgCost"`,
  sellingPrice: `p."sellingPrice"`,
  createdAt: `p."createdAt"`,
  updatedAt: `p."updatedAt"`,
};

function buildWhereConditions(params: ProductSearchParams): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`1 = 1`];

  if (params.storeId) {
    conditions.push(Prisma.sql`p."storeId" = ${params.storeId}`);
  }

  const q = params.q?.trim();
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      Prisma.sql`(p."name" ILIKE ${pattern} OR p."sku" ILIKE ${pattern} OR COALESCE(p."barcode", '') ILIKE ${pattern})`,
    );
  }
  if (params.categoryId) {
    conditions.push(Prisma.sql`p."categoryId" = ${params.categoryId}`);
  }
  if (params.supplierId) {
    conditions.push(Prisma.sql`p."preferredSupplierId" = ${params.supplierId}`);
  }
  if (params.status && params.status !== "ALL") {
    conditions.push(Prisma.sql`p."status"::text = ${params.status}`);
  }
  if (params.createdFrom) {
    conditions.push(Prisma.sql`p."createdAt" >= ${new Date(params.createdFrom)}`);
  }
  if (params.createdTo) {
    const end = new Date(params.createdTo);
    end.setUTCHours(23, 59, 59, 999);
    conditions.push(Prisma.sql`p."createdAt" <= ${end}`);
  }
  if (params.updatedFrom) {
    conditions.push(Prisma.sql`p."updatedAt" >= ${new Date(params.updatedFrom)}`);
  }
  if (params.updatedTo) {
    const end = new Date(params.updatedTo);
    end.setUTCHours(23, 59, 59, 999);
    conditions.push(Prisma.sql`p."updatedAt" <= ${end}`);
  }

  return Prisma.join(conditions, " AND ");
}

export async function searchProductsOptimized(params: ProductSearchParams) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const sortCol = SORT_EXPRESSION_MAP[params.sortBy ?? "createdAt"] ?? `p."createdAt"`;
  const sortDir = params.sortOrder === "asc" ? "ASC" : "DESC";
  const orderClause = Prisma.raw(`${sortCol} ${sortDir}, p."id" ASC`);

  const whereSql = buildWhereConditions(params);
  const whJoinFilter = params.warehouseId
    ? Prisma.sql`AND sb."warehouseId" = ${params.warehouseId}`
    : Prisma.empty;

  const stockHavingClause =
    params.stockStatus === "OUT_OF_STOCK"
      ? Prisma.sql`WHERE total_on_hand <= 0`
      : params.stockStatus === "LOW_STOCK"
        ? Prisma.sql`WHERE total_on_hand > 0 AND total_on_hand <= min_stock`
        : params.stockStatus === "IN_STOCK"
          ? Prisma.sql`WHERE total_on_hand > min_stock`
          : Prisma.empty;

  const dbStart = performance.now();

  const rankedRows = await prisma.$queryRaw<
    Array<{ id: string; total_on_hand: number; total_count: number }>
  >`
    WITH aggregated AS (
      SELECT
        p."id",
        p."name",
        p."weightedAvgCost",
        p."sellingPrice",
        p."createdAt",
        p."updatedAt",
        p."minStockLevel" AS min_stock,
        COALESCE(SUM(sb."quantityOnHand"), 0)::int AS total_on_hand
      FROM "Product" p
      LEFT JOIN "StockBalance" sb
        ON sb."productId" = p."id" ${whJoinFilter}
      WHERE ${whereSql}
      GROUP BY p."id"
    ),
    filtered AS (
      SELECT * FROM aggregated
      ${stockHavingClause}
    )
    SELECT
      "id",
      total_on_hand,
      COUNT(*) OVER()::int AS total_count
    FROM filtered p
    ORDER BY ${orderClause}
    LIMIT ${pageSize}
    OFFSET ${offset}
  `;

  const pagedIds = rankedRows.map((r) => r.id);
  const total = rankedRows[0]?.total_count ?? 0;

  const detailedRows =
    pagedIds.length === 0
      ? []
      : await prisma.product.findMany({
          where: { id: { in: pagedIds } },
          select: {
            id: true,
            sku: true,
            barcode: true,
            name: true,
            description: true,
            unit: true,
            costPrice: true,
            weightedAvgCost: true,
            sellingPrice: true,
            minStockLevel: true,
            reorderQty: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            category: { select: { id: true, code: true, name: true } },
            preferredSupplier: { select: { id: true, code: true, name: true, status: true } },
            stockBalances: {
              where: params.warehouseId ? { warehouseId: params.warehouseId } : undefined,
              select: {
                warehouseId: true,
                quantityOnHand: true,
                warehouse: { select: { id: true, code: true, name: true } },
              },
            },
          },
        });

  const dbMs = Number((performance.now() - dbStart).toFixed(2));

  // Preserve exact SQL ORDER BY sequence
  const detailMap = new Map(detailedRows.map((d) => [d.id, d]));
  const products = rankedRows
    .map((r) => {
      const p = detailMap.get(r.id);
      if (!p) return null;
      const totalOnHand = Number(r.total_on_hand);
      const stockState =
        totalOnHand <= 0
          ? ("OUT_OF_STOCK" as const)
          : totalOnHand <= p.minStockLevel
            ? ("LOW_STOCK" as const)
            : ("IN_STOCK" as const);
      return {
        ...p,
        costPrice: Number(p.costPrice),
        weightedAvgCost: Number(p.weightedAvgCost),
        sellingPrice: Number(p.sellingPrice),
        totalOnHand,
        totalValuation: Number((totalOnHand * Number(p.weightedAvgCost)).toFixed(2)),
        stockState,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  return {
    products,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    dbMs,
    searchMethod: params.q?.trim() ? "POSTGRES_BTREE_PG_TRGM_CTE" : "POSTGRES_BTREE_CTE",
  };
}

export async function explainProductSearchPlan(params: ProductSearchParams) {
  const whereSql = buildWhereConditions(params);
  const sortCol = SORT_EXPRESSION_MAP[params.sortBy ?? "createdAt"] ?? `p."createdAt"`;
  const safeSortCol = sortCol === "total_on_hand" ? `p."createdAt"` : sortCol;
  const sortDir = params.sortOrder === "asc" ? "ASC" : "DESC";
  const orderClause = Prisma.raw(`${safeSortCol} ${sortDir}, p."id" ASC`);

  const planRows = await prisma.$queryRaw<Array<{ "QUERY PLAN": unknown }>>`
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT p."id", p."sku", p."name"
    FROM "Product" p
    WHERE ${whereSql}
    ORDER BY ${orderClause}
    LIMIT 20
  `;

  return extractPostgresPlanSummary(planRows[0]?.["QUERY PLAN"]);
}

export async function quickSearchGlobal(queryText: string, storeId?: string | null) {
  const q = queryText.trim();
  const dbStart = performance.now();
  const storeFilter = storeId ? { storeId } : {};

  const [products, suppliers, purchaseOrders, goodsReceipts, transfers] =
    await Promise.all([
      prisma.product.findMany({
        where: {
          ...storeFilter,
          OR: [
            { sku: { contains: q, mode: "insensitive" } },
            { barcode: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
          ],
        },
        take: 5,
        orderBy: { name: "asc" },
        select: {
          id: true,
          sku: true,
          barcode: true,
          name: true,
          status: true,
          weightedAvgCost: true,
        },
      }),
      prisma.supplier.findMany({
        where: {
          ...storeFilter,
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
          ],
        },
        take: 4,
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true, status: true },
      }),
      prisma.purchaseOrder.findMany({
        where: { ...storeFilter, poNumber: { contains: q, mode: "insensitive" } },
        take: 4,
        orderBy: { createdAt: "desc" },
        select: { id: true, poNumber: true, status: true, totalAmount: true },
      }),
      prisma.goodsReceipt.findMany({
        where: { ...storeFilter, grnNumber: { contains: q, mode: "insensitive" } },
        take: 4,
        orderBy: { receivedAt: "desc" },
        select: { id: true, grnNumber: true, status: true },
      }),
      prisma.stockTransfer.findMany({
        where: { ...storeFilter, transferNumber: { contains: q, mode: "insensitive" } },
        take: 4,
        orderBy: { requestedAt: "desc" },
        select: { id: true, transferNumber: true, status: true },
      }),
    ]);

  const dbMs = Number((performance.now() - dbStart).toFixed(2));
  const totalCount =
    products.length +
    suppliers.length +
    purchaseOrders.length +
    goodsReceipts.length +
    transfers.length;

  return {
    results: {
      products: products.map((p) => ({
        ...p,
        weightedAvgCost: Number(p.weightedAvgCost),
        href: `/products?q=${encodeURIComponent(p.sku)}`,
      })),
      suppliers: suppliers.map((s) => ({ ...s, href: "/suppliers" })),
      purchaseOrders: purchaseOrders.map((po) => ({
        ...po,
        totalAmount: Number(po.totalAmount),
        href: "/purchases",
      })),
      goodsReceipts: goodsReceipts.map((g) => ({ ...g, href: "/receiving" })),
      transfers: transfers.map((t) => ({ ...t, href: "/warehouses" })),
    },
    totalCount,
    dbMs,
  };
}
