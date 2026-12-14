import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { getNotificationHistory } from "@/server/notifications";

export async function GET(request: Request) {
  try {
    const actor = await requireAuth(undefined, { resource: "GET /api/notifications/history" });
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const status =
      statusParam === "unread" || statusParam === "read" ? statusParam : "all";

    const payload = await getNotificationHistory(actor.id, {
      status,
      category: searchParams.get("category"),
      q: searchParams.get("q"),
      page: Number(searchParams.get("page") ?? "1") || 1,
      pageSize: Number(searchParams.get("pageSize") ?? "20") || 20,
    });
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
