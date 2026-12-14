import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createPurchaseRequestSchema, handleApiError } from "@/lib/validations";
import { createPurchaseRequestOp } from "@/server/procurement";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/purchases/requests",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const prs = await prisma.purchaseRequest.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true, weightedAvgCost: true },
            },
          },
        },
        purchaseOrder: { select: { id: true, poNumber: true } },
      },
    });

    return NextResponse.json({
      purchaseRequests: prs.map((pr) => ({
        ...pr,
        createdAt: pr.createdAt.toISOString(),
        approvedAt: pr.approvedAt?.toISOString() ?? null,
        items: pr.items.map((it) => ({
          ...it,
          estimatedUnitCost: Number(it.estimatedUnitCost),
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
    const actor = await requireAuth(PERMISSIONS.PR_CREATE, {
      resource: "POST /api/purchases/requests",
    });

    const body = await request.json();
    const parsed = createPurchaseRequestSchema.parse(body);
    const created = await createPurchaseRequestOp(actor, parsed);

    return NextResponse.json(
      {
        purchaseRequest: {
          ...created,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
