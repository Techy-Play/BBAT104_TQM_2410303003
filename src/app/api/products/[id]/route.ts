import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateProductSchema } from "@/lib/validations";
import { FORBIDDEN_PRODUCT_EDIT_KEYS, updateProductOp } from "@/server/catalog";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/products/[id]" });
    const { id } = await context.params;

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        category: { select: { id: true, code: true, name: true } },
        preferredSupplier: { select: { id: true, code: true, name: true, status: true } },
        stockBalances: {
          select: {
            warehouseId: true,
            quantityOnHand: true,
            warehouse: { select: { id: true, code: true, name: true } },
          },
        },
        stockMovements: {
          orderBy: { createdAt: "desc" },
          take: 30,
          select: {
            id: true,
            movementNumber: true,
            type: true,
            quantityDelta: true,
            auditQty: true,
            previousStock: true,
            resultingStock: true,
            referenceCode: true,
            reason: true,
            createdAt: true,
            warehouse: { select: { code: true, name: true } },
            performedBy: { select: { name: true, role: true } },
          },
        },
      },
    });

    if (!product) {
      return jsonError("Product not found.", 404);
    }
    assertRecordStore(actor, product.storeId, "product");

    const totalOnHand = product.stockBalances.reduce((sum, b) => sum + b.quantityOnHand, 0);

    return NextResponse.json({
      product: {
        ...product,
        costPrice: Number(product.costPrice),
        weightedAvgCost: Number(product.weightedAvgCost),
        sellingPrice: Number(product.sellingPrice),
        totalOnHand,
        totalValuation: Number((totalOnHand * Number(product.weightedAvgCost)).toFixed(2)),
        stockMovements: product.stockMovements.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_WRITE, {
      resource: "PATCH /api/products/[id]",
    });

    const rawBody = (await request.json()) as Record<string, unknown>;
    for (const forbiddenKey of FORBIDDEN_PRODUCT_EDIT_KEYS) {
      if (forbiddenKey in rawBody && rawBody[forbiddenKey] !== undefined) {
        return jsonError(
          `Direct modification of "${forbiddenKey}" is prohibited. Stock changes must use Stock Adjustments, Material Issues, Returns, or GRN.`,
          400,
        );
      }
    }

    const { id } = await context.params;
    const parsed = updateProductSchema.parse(rawBody);

    if (parsed.status === "INACTIVE" || parsed.status === "DISCONTINUED") {
      await requireAuth(PERMISSIONS.PRODUCT_DELETE, {
        resource: "PATCH /api/products/[id] (lifecycle deactivate)",
      });
    }

    const updated = await updateProductOp(actor, id, parsed);

    return NextResponse.json({
      product: {
        ...updated,
        costPrice: Number(updated.costPrice),
        weightedAvgCost: Number(updated.weightedAvgCost),
        sellingPrice: Number(updated.sellingPrice),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
