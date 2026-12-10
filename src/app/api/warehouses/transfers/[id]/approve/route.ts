import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, resolveDecisionSchema } from "@/lib/validations";
import { resolveStockTransferOp } from "@/server/transfers";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TRANSFER_APPROVE, {
      resource: "POST /api/warehouses/transfers/[id]/approve",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = resolveDecisionSchema.parse(body);

    const resolved = await resolveStockTransferOp(
      actor,
      id,
      parsed.decision,
      parsed.rejectionReason,
    );

    return NextResponse.json({
      transfer: {
        ...resolved,
        requestedAt: resolved.requestedAt.toISOString(),
        approvedAt: resolved.approvedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
