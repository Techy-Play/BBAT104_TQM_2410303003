import { NextResponse } from "next/server";
import { ForbiddenError, requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";
import { getTqmOverview } from "@/server/tqm";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_VIEW, {
      resource: "GET /api/tqm",
    });
    if (!actor.isSuperAdmin) {
      throw new ForbiddenError(
        "Only the platform owner (Super Admin) can access the TQM & Quality Assurance Hub.",
      );
    }
    const overview = await getTqmOverview(null);
    return NextResponse.json(overview);
  } catch (error) {
    return handleApiError(error);
  }
}
