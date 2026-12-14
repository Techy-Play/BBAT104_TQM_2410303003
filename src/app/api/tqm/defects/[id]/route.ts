import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, updateDefectStatusSchema } from "@/lib/validations";
import { updateDefectStatus } from "@/server/tqm";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_WRITE, {
      resource: "PATCH /api/tqm/defects/[id]",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const { id } = await params;
    const body = updateDefectStatusSchema.parse(await request.json());
    const defect = await updateDefectStatus(actor.id, id, body.status, storeId);
    return NextResponse.json({ defect });
  } catch (error) {
    return handleApiError(error);
  }
}
