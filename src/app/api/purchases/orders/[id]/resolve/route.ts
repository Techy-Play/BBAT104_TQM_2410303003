import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, resolveDecisionSchema } from "@/lib/validations";
import { resolvePurchaseOrderOp } from "@/server/procurement";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.PO_APPROVE, {
      resource: "POST /api/purchases/orders/[id]/resolve",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = resolveDecisionSchema.parse(body);

    const resolved = await resolvePurchaseOrderOp(
      actor,
      id,
      parsed.decision,
      parsed.rejectionReason,
    );

    return NextResponse.json({
      purchaseOrder: {
        ...resolved,
        totalAmount: Number(resolved.totalAmount),
        createdAt: resolved.createdAt.toISOString(),
        approvedAt: resolved.approvedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
