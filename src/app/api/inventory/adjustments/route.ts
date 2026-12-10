import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createAdjustmentSchema, handleApiError } from "@/lib/validations";
import { createStockAdjustmentOp } from "@/server/inventory-ops";

export async function GET() {
  try {
    await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/inventory/adjustments",
    });

    const adjustments = await prisma.stockAdjustment.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true, unit: true } },
        requestedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
      },
    });

    return NextResponse.json({
      adjustments: adjustments.map((a) => ({
        ...a,
        estimatedValue: Number(a.estimatedValue),
        createdAt: a.createdAt.toISOString(),
        resolvedAt: a.resolvedAt?.toISOString() ?? null,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADJUSTMENT_REQUEST, {
      resource: "POST /api/inventory/adjustments",
    });

    const body = await request.json();
    const parsed = createAdjustmentSchema.parse(body);

    const created = await createStockAdjustmentOp(actor, parsed);

    return NextResponse.json(
      {
        adjustment: {
          ...created,
          estimatedValue: Number(created.estimatedValue),
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
