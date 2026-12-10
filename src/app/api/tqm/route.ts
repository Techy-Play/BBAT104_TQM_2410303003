import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";
import { getTqmOverview } from "@/server/tqm";

export async function GET() {
  try {
    await requireAuth(PERMISSIONS.TQM_VIEW, {
      resource: "GET /api/tqm",
    });
    const overview = await getTqmOverview();
    return NextResponse.json(overview);
  } catch (error) {
    return handleApiError(error);
  }
}
