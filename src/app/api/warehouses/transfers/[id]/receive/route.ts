import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, receiveTransferSchema } from "@/lib/validations";
import { receiveStockTransferOp } from "@/server/transfers";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TRANSFER_DISPATCH_RECEIVE, {
      resource: "POST /api/warehouses/transfers/[id]/receive",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = receiveTransferSchema.parse(body);

    const received = await receiveStockTransferOp(actor, id, parsed);

    return NextResponse.json({
      transfer: {
        ...received,
        receivedAt: received.receivedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
