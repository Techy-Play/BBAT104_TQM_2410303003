import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, resolveDecisionSchema } from "@/lib/validations";
import { resolveStockAdjustmentOp } from "@/server/inventory-ops";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(
      [PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL, PERMISSIONS.ADJUSTMENT_APPROVE_HIGH],
      { resource: "POST /api/inventory/adjustments/[id]/resolve" },
    );

    const { id } = await context.params;
    const body = await request.json();
    const parsed = resolveDecisionSchema.parse(body);

    const resolved = await resolveStockAdjustmentOp(
      actor,
      id,
      parsed.decision,
      parsed.rejectionReason,
    );

    return NextResponse.json({
      adjustment: {
        ...resolved,
        estimatedValue: Number(resolved.estimatedValue),
        createdAt: resolved.createdAt.toISOString(),
        resolvedAt: resolved.resolvedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
