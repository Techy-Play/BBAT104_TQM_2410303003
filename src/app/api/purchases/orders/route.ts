import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createPurchaseOrderSchema, handleApiError } from "@/lib/validations";
import { createPurchaseOrderOp } from "@/server/procurement";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/purchases/orders",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const orders = await prisma.purchaseOrder.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        supplier: { select: { id: true, code: true, name: true, status: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        pr: { select: { id: true, prNumber: true } },
        createdBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
        dispatches: {
          where: { status: "SUBMITTED" },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            dispatchNumber: true,
            carrier: true,
            trackingRef: true,
            dispatchQtyInfo: true,
          },
        },
      },
    });

    return NextResponse.json({
      purchaseOrders: orders.map((po) => ({
        ...po,
        totalAmount: Number(po.totalAmount),
        expectedDeliveryDate: po.expectedDeliveryDate?.toISOString() ?? null,
        createdAt: po.createdAt.toISOString(),
        approvedAt: po.approvedAt?.toISOString() ?? null,
        items: po.items.map((it) => ({
          ...it,
          unitCost: Number(it.unitCost),
        })),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PO_CREATE, {
      resource: "POST /api/purchases/orders",
    });

    const body = await request.json();
    const parsed = createPurchaseOrderSchema.parse(body);
    const created = await createPurchaseOrderOp(actor, parsed);

    return NextResponse.json(
      {
        purchaseOrder: {
          ...created,
          totalAmount: Number(created.totalAmount),
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
