import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { getUserNotifications } from "@/server/notifications";

export async function GET(request: Request) {
  try {
    const actor = await requireAuth(undefined, { resource: "GET /api/notifications" });
    const { searchParams } = new URL(request.url);
    const limitParam = Number(searchParams.get("limit") ?? "25");
    const limit = Number.isFinite(limitParam) ? limitParam : 25;

    const payload = await getUserNotifications(actor.id, limit);
    return NextResponse.json(payload);
  } catch (error) {
    return handleApiError(error);
  }
}
