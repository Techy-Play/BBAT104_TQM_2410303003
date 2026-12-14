import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { createSupplierInvoiceSchema, handleApiError, jsonError } from "@/lib/validations";
import { listStoreInvoices, recordSupplierInvoiceOp } from "@/server/ap-invoices";

export async function GET(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PURCHASING_VIEW, {
      resource: "GET /api/purchases/invoices",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const { searchParams } = new URL(request.url);
    const invoices = await listStoreInvoices(storeId, {
      matchStatus: searchParams.get("matchStatus"),
      paymentStatus: searchParams.get("paymentStatus"),
      poId: searchParams.get("poId"),
    });
    return NextResponse.json({ invoices });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.INVOICE_CREATE, {
      resource: "POST /api/purchases/invoices",
    });
    const storeId = requireStoreScope(actor);
    const limit = await checkDistributedRateLimit(`inv-create:${actor.id}`, 30, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many supplier invoice submissions. Wait a moment.", 429);
    }

    const parsed = createSupplierInvoiceSchema.parse(await request.json());
    const created = await recordSupplierInvoiceOp(
      { id: actor.id, role: actor.role, storeId },
      parsed,
    );

    const [invoice] = await listStoreInvoices(storeId, { poId: created.poId });
    const exact = (await listStoreInvoices(storeId)).find((row) => row.id === created.id) ?? invoice;
    return NextResponse.json({ invoice: exact, matchStatus: created.matchStatus }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
