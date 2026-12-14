import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { createPdcaSchema, handleApiError } from "@/lib/validations";
import { createPdcaAction } from "@/server/tqm";

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_WRITE, {
      resource: "POST /api/tqm/pdca",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const body = createPdcaSchema.parse(await request.json());
    const pdca = await createPdcaAction(actor.id, body, storeId);
    return NextResponse.json({ pdca }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
