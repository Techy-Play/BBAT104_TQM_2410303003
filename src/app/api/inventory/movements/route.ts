import type { Prisma, StockMovementType } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";

export async function GET(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/inventory/movements",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const { searchParams } = new URL(request.url);
    const warehouseId = searchParams.get("warehouseId")?.trim() ?? "";
    const type = searchParams.get("type")?.trim() ?? "ALL";
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") ?? 30)));

    const where: Prisma.StockMovementWhereInput = {
      ...(storeId ? { storeId } : {}),
      ...(warehouseId ? { warehouseId } : {}),
      ...(type !== "ALL" ? { type: type as StockMovementType } : {}),
    };

    const [movements, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          movementNumber: true,
          type: true,
          quantityDelta: true,
          auditQty: true,
          previousStock: true,
          resultingStock: true,
          unitCost: true,
          referenceDocType: true,
          referenceCode: true,
          reason: true,
          batchNumber: true,
          expiryDate: true,
          createdAt: true,
          product: { select: { sku: true, name: true, unit: true } },
          warehouse: { select: { code: true, name: true } },
          performedBy: { select: { name: true, role: true } },
          approvedBy: { select: { name: true, role: true } },
        },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return NextResponse.json({
      movements: movements.map((m) => ({
        ...m,
        unitCost: Number(m.unitCost),
        expiryDate: m.expiryDate?.toISOString() ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
