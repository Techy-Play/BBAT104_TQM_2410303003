import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createProductSchema, handleApiError } from "@/lib/validations";
import { createProductOp } from "@/server/catalog";

export async function GET(request: Request) {
  const apiStart = performance.now();
  try {
    await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/products" });

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";
    const categoryId = searchParams.get("categoryId")?.trim() ?? "";
    const supplierId = searchParams.get("supplierId")?.trim() ?? "";
    const warehouseId = searchParams.get("warehouseId")?.trim() ?? "";
    const status = searchParams.get("status")?.trim() ?? "ALL";
    const stockStatus = searchParams.get("stockStatus")?.trim() ?? "ALL";
    const sortBy = searchParams.get("sortBy") ?? "createdAt";
    const sortOrder = searchParams.get("sortOrder") === "asc" ? "asc" : "desc";
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(5, Number(searchParams.get("pageSize") ?? 20)));

    const where: Prisma.ProductWhereInput = {
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
              { barcode: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(supplierId ? { preferredSupplierId: supplierId } : {}),
      ...(status !== "ALL"
        ? { status: status as "ACTIVE" | "INACTIVE" | "DISCONTINUED" }
        : {}),
      ...(warehouseId
        ? { stockBalances: { some: { warehouseId } } }
        : {}),
    };

    const orderByMap: Record<string, Prisma.ProductOrderByWithRelationInput[]> = {
      name: [{ name: sortOrder }, { id: "asc" }],
      costPrice: [{ weightedAvgCost: sortOrder }, { id: "asc" }],
      sellingPrice: [{ sellingPrice: sortOrder }, { id: "asc" }],
      createdAt: [{ createdAt: sortOrder }, { id: "asc" }],
      updatedAt: [{ updatedAt: sortOrder }, { id: "asc" }],
    };

    const dbStart = performance.now();
    const rawRows = await prisma.product.findMany({
      where,
      orderBy: orderByMap[sortBy] ?? orderByMap.createdAt,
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
          where: warehouseId ? { warehouseId } : undefined,
          select: {
            warehouseId: true,
            quantityOnHand: true,
            warehouse: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });
    const dbMs = Number((performance.now() - dbStart).toFixed(2));

    let enriched = rawRows.map((p) => {
      const totalOnHand = p.stockBalances.reduce((acc, b) => acc + b.quantityOnHand, 0);
      const stockState =
        totalOnHand <= 0
          ? "OUT_OF_STOCK"
          : totalOnHand <= p.minStockLevel
            ? "LOW_STOCK"
            : "IN_STOCK";
      return {
        ...p,
        costPrice: Number(p.costPrice),
        weightedAvgCost: Number(p.weightedAvgCost),
        sellingPrice: Number(p.sellingPrice),
        totalOnHand,
        totalValuation: Number((totalOnHand * Number(p.weightedAvgCost)).toFixed(2)),
        stockState,
      };
    });

    if (stockStatus !== "ALL") {
      enriched = enriched.filter((p) => p.stockState === stockStatus);
    }

    if (sortBy === "quantity") {
      enriched.sort((a, b) =>
        sortOrder === "asc" ? a.totalOnHand - b.totalOnHand : b.totalOnHand - a.totalOnHand,
      );
    }

    const total = enriched.length;
    const paged = enriched.slice((page - 1) * pageSize, page * pageSize);
    const apiMs = Number((performance.now() - apiStart).toFixed(2));

    return NextResponse.json({
      products: paged,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      timing: { dbMs, apiMs },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_WRITE, {
      resource: "POST /api/products",
    });

    const body = await request.json();
    const parsed = createProductSchema.parse(body);
    const product = await createProductOp(actor, parsed);

    return NextResponse.json(
      {
        product: {
          ...product,
          costPrice: Number(product.costPrice),
          weightedAvgCost: Number(product.weightedAvgCost),
          sellingPrice: Number(product.sellingPrice),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
