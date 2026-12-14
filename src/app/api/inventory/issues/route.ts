import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createMaterialIssueSchema, handleApiError } from "@/lib/validations";
import { createMaterialIssueOp } from "@/server/inventory-ops";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/inventory/issues" });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const issues = await prisma.materialIssue.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { issuedAt: "desc" },
      take: 40,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        issuedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
      },
    });

    return NextResponse.json({
      issues: issues.map((iss) => ({
        ...iss,
        totalEstimatedValue: Number(iss.totalEstimatedValue),
        issuedAt: iss.issuedAt.toISOString(),
        approvedAt: iss.approvedAt?.toISOString() ?? null,
        items: iss.items.map((it) => ({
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
    const actor = await requireAuth(PERMISSIONS.ISSUE_CREATE, {
      resource: "POST /api/inventory/issues",
    });

    const body = await request.json();
    const parsed = createMaterialIssueSchema.parse(body);

    const created = await createMaterialIssueOp(actor, {
      warehouseId: parsed.warehouseId,
      recipientDepartment: parsed.recipientDepartment,
      recipientName: parsed.recipientName || null,
      idempotencyKey: parsed.idempotencyKey,
      notes: parsed.notes || null,
      items: parsed.items.map((item) => ({
        productId: item.productId,
        issuedQty: item.issuedQty,
        batchNumber: item.batchNumber || null,
        expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
      })),
    });

    return NextResponse.json(
      {
        issue: {
          ...created,
          totalEstimatedValue: Number(created.totalEstimatedValue),
          issuedAt: created.issuedAt.toISOString(),
        },
      },
      { status: created.status === "PENDING_APPROVAL" ? 202 : 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
