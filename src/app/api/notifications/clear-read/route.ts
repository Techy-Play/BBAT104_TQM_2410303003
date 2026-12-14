import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { clearReadNotifications } from "@/server/notifications";

export async function POST() {
  try {
    const actor = await requireAuth(undefined, { resource: "POST /api/notifications/clear-read" });
    const result = await clearReadNotifications(actor.id);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
