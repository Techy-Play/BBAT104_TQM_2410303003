import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, runBenchmarkSchema } from "@/lib/validations";
import { executeIsolatedBenchmark } from "@/server/benchmarks";

export async function POST(request: Request) {
  const apiStart = performance.now();
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "POST /api/benchmarks/run",
    });

    const clientIp = getClientIp(request.headers);
    const [userLimit, ipLimit] = await Promise.all([
      checkDistributedRateLimit(`bench-run:user:${actor.id}`, 15, 60 * 1000),
      checkDistributedRateLimit(`bench-run:ip:${clientIp}`, 30, 60 * 1000),
    ]);
    if (!userLimit.allowed || !ipLimit.allowed) {
      const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds, 1);
      const res = jsonError("Benchmark rate limit reached. Wait a few seconds and retry.", 429);
      res.headers.set("Retry-After", String(retryAfter));
      return res;
    }

    const body = await request.json();
    const parsed = runBenchmarkSchema.parse(body);

    const result = await executeIsolatedBenchmark(actor.id, {
      ...parsed,
      apiStartMs: apiStart,
    });

    return NextResponse.json({
      benchmark: {
        ...result.benchmark,
        createdAt: result.benchmark.createdAt.toISOString(),
      },
      iterationDbTimingsMs: result.iterationDbTimingsMs,
      queryPlan: result.queryPlan,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("not seeded yet")) {
      return jsonError(error.message, 400);
    }
    return handleApiError(error);
  }
}
