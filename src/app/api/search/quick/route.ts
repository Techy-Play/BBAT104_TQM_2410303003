import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError } from "@/lib/validations";
import { quickSearchGlobal } from "@/server/search";

export async function GET(request: Request) {
  const apiStart = performance.now();
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "GET /api/search/quick",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";

    if (q.length < 1) {
      return jsonError("Enter at least 1 character to search.", 400);
    }

    const res = await quickSearchGlobal(q, storeId);
    const apiMs = Number((performance.now() - apiStart).toFixed(2));

    return NextResponse.json({
      results: res.results,
      totalCount: res.totalCount,
      timing: {
        dbMs: res.dbMs,
        apiMs,
        searchMethod: "PARALLEL_INDEXED_QUICK_SEARCH",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
