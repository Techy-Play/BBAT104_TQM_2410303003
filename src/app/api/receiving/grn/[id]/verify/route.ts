import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, verifyGrnDiscrepancySchema } from "@/lib/validations";
import { verifyGrnDiscrepancyOp } from "@/server/procurement";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.GRN_VERIFY_DISCREPANCY, {
      resource: "POST /api/receiving/grn/[id]/verify",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = verifyGrnDiscrepancySchema.parse(body);

    const verified = await verifyGrnDiscrepancyOp(actor, id, parsed);

    return NextResponse.json({
      goodsReceipt: {
        ...verified,
        receivedAt: verified.receivedAt.toISOString(),
        verifiedAt: verified.verifiedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
