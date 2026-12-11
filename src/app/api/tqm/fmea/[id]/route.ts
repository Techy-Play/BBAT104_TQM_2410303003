import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, updateFmeaSchema } from "@/lib/validations";
import { updateFmeaItem } from "@/server/tqm";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_WRITE, {
      resource: "PATCH /api/tqm/fmea/[id]",
    });
    const { id } = await params;
    const body = updateFmeaSchema.parse(await request.json());
    const fmeaItem = await updateFmeaItem(actor.id, id, body);
    return NextResponse.json({ fmeaItem });
  } catch (error) {
    return handleApiError(error);
  }
}
