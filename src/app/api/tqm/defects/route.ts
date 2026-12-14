import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { createDefectSchema, handleApiError } from "@/lib/validations";
import { notifyRoles } from "@/server/notifications";
import { createDefectLog } from "@/server/tqm";

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.TQM_WRITE, {
      resource: "POST /api/tqm/defects",
    });
    const body = createDefectSchema.parse(await request.json());
    const defect = await createDefectLog(actor.id, body);
    await notifyRoles(["TQM_AUDITOR", "ADMIN"], {
      category: "TQM",
      title: "Quality Defect Logged",
      message: `${defect.defectCode} (${defect.severity}) in ${defect.module}: ${defect.title}.`,
      href: "/tqm",
      entityType: "DefectLog",
      entityId: defect.id,
      eventKey: `tqm-defect:${defect.id}`,
      excludeUserId: actor.id,
    });
    return NextResponse.json({ defect }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
