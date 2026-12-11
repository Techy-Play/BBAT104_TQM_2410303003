import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { benchmarkClientTimingSchema, handleApiError } from "@/lib/validations";
import { recordBenchmarkClientTiming } from "@/server/benchmarks";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "PATCH /api/benchmarks/[id]/client-timing",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = benchmarkClientTimingSchema.parse(body);

    await recordBenchmarkClientTiming(id, actor.id, parsed.clientMs);
    return NextResponse.json({ recorded: true, clientMs: parsed.clientMs });
  } catch (error) {
    return handleApiError(error);
  }
}
