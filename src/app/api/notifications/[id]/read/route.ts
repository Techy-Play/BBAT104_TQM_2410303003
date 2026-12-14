import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { markNotificationRead } from "@/server/notifications";

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(undefined, {
      resource: "PATCH /api/notifications/[id]/read",
    });
    const { id } = await context.params;

    const updated = await markNotificationRead(actor.id, id);
    if (!updated) {
      return NextResponse.json({ error: "Notification not found." }, { status: 404 });
    }

    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
