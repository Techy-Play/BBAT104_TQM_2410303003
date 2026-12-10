import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { dispatchTransferSchema, handleApiError } from "@/lib/validations";
import { dispatchStockTransferOp } from "@/server/transfers";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TRANSFER_DISPATCH_RECEIVE, {
      resource: "POST /api/warehouses/transfers/[id]/dispatch",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = dispatchTransferSchema.parse(body);

    const dispatched = await dispatchStockTransferOp(
      actor,
      id,
      parsed.dispatchIdempotencyKey,
    );

    return NextResponse.json({
      transfer: {
        ...dispatched,
        dispatchedAt: dispatched.dispatchedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
