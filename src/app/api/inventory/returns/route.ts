import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createMaterialReturnSchema, handleApiError } from "@/lib/validations";
import { createMaterialReturnOp } from "@/server/inventory-ops";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/inventory/returns" });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const returns = await prisma.materialReturn.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { returnedAt: "desc" },
      take: 40,
      include: {
        issue: { select: { issueNumber: true, recipientDepartment: true } },
        warehouse: { select: { code: true, name: true } },
        returnedBy: { select: { name: true, role: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
      },
    });

    return NextResponse.json({
      returns: returns.map((r) => ({
        ...r,
        returnedAt: r.returnedAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.RETURN_CREATE, {
      resource: "POST /api/inventory/returns",
    });

    const body = await request.json();
    const parsed = createMaterialReturnSchema.parse(body);

    const created = await createMaterialReturnOp(actor, {
      issueId: parsed.issueId,
      idempotencyKey: parsed.idempotencyKey,
      reason: parsed.reason,
      items: parsed.items.map((item) => ({
        issueItemId: item.issueItemId,
        returnQty: item.returnQty,
        batchNumber: item.batchNumber || null,
        expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
      })),
    });

    return NextResponse.json(
      {
        materialReturn: {
          ...created,
          returnedAt: created.returnedAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
