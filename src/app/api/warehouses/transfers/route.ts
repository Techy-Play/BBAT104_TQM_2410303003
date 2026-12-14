import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createStockTransferSchema, handleApiError } from "@/lib/validations";
import { createStockTransferOp } from "@/server/transfers";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/warehouses/transfers",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const transfers = await prisma.stockTransfer.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { requestedAt: "desc" },
      take: 40,
      include: {
        sourceWarehouse: { select: { id: true, code: true, name: true } },
        destinationWarehouse: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
        dispatchedBy: { select: { id: true, name: true, role: true } },
        receivedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true, weightedAvgCost: true },
            },
          },
        },
      },
    });

    return NextResponse.json({
      transfers: transfers.map((t) => ({
        ...t,
        requestedAt: t.requestedAt.toISOString(),
        approvedAt: t.approvedAt?.toISOString() ?? null,
        dispatchedAt: t.dispatchedAt?.toISOString() ?? null,
        receivedAt: t.receivedAt?.toISOString() ?? null,
        items: t.items.map((it) => ({
          ...it,
          product: {
            ...it.product,
            weightedAvgCost: Number(it.product.weightedAvgCost),
          },
        })),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.TRANSFER_REQUEST, {
      resource: "POST /api/warehouses/transfers",
    });

    const body = await request.json();
    const parsed = createStockTransferSchema.parse(body);

    const created = await createStockTransferOp(actor, parsed);

    return NextResponse.json(
      {
        transfer: {
          ...created,
          requestedAt: created.requestedAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
