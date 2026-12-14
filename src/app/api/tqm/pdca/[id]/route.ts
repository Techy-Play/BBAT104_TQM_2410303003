import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, updatePdcaSchema } from "@/lib/validations";
import { updatePdcaAction } from "@/server/tqm";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_WRITE, {
      resource: "PATCH /api/tqm/pdca/[id]",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const { id } = await params;
    const body = updatePdcaSchema.parse(await request.json());
    const pdca = await updatePdcaAction(actor.id, id, body, storeId);
    return NextResponse.json({ pdca });
  } catch (error) {
    return handleApiError(error);
  }
}
