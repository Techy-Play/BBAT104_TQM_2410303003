import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, resolveSupplierInvoiceSchema } from "@/lib/validations";
import { resolveSupplierInvoiceOp } from "@/server/ap-invoices";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.INVOICE_APPROVE, {
      resource: "POST /api/purchases/invoices/[id]/resolve",
    });
    const storeId = requireStoreScope(actor);
    const { id } = await context.params;
    const parsed = resolveSupplierInvoiceSchema.parse(await request.json());

    const updated = await resolveSupplierInvoiceOp(
      { id: actor.id, role: actor.role, storeId },
      id,
      {
        decision: parsed.decision,
        reason: parsed.reason?.trim() ?? "",
      },
    );

    return NextResponse.json({ invoice: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
