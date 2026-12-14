import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, recordInvoicePaymentSchema } from "@/lib/validations";
import { recordInvoicePaymentOp } from "@/server/ap-invoices";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.INVOICE_APPROVE, {
      resource: "POST /api/purchases/invoices/[id]/pay",
    });
    const storeId = requireStoreScope(actor);
    const { id } = await context.params;
    const parsed = recordInvoicePaymentSchema.parse(await request.json());

    const updated = await recordInvoicePaymentOp(
      { id: actor.id, role: actor.role, storeId },
      id,
      parsed,
    );

    return NextResponse.json({ invoice: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
