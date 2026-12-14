import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";
import { getTqmOverview } from "@/server/tqm";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_VIEW, {
      resource: "GET /api/tqm",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const overview = await getTqmOverview(storeId);
    return NextResponse.json(overview);
  } catch (error) {
    return handleApiError(error);
  }
}
