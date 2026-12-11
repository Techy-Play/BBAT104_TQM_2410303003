import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, seedBenchmarkSchema } from "@/lib/validations";
import { seedBenchmarkDataset } from "@/server/benchmarks";

export async function POST(request: Request) {
  try {
    // Only Admin or Inventory Manager can seed isolated benchmark tables
    const actor = await requireAuth(PERMISSIONS.PRODUCT_WRITE, {
      resource: "POST /api/benchmarks/seed",
    });

    const clientIp = getClientIp(request.headers);
    const [userLimit, ipLimit] = await Promise.all([
      checkDistributedRateLimit(`bench-seed:user:${actor.id}`, 6, 60 * 1000),
      checkDistributedRateLimit(`bench-seed:ip:${clientIp}`, 12, 60 * 1000),
    ]);
    if (!userLimit.allowed || !ipLimit.allowed) {
      const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds, 1);
      const res = jsonError("Rate limit exceeded for benchmark seeding.", 429);
      res.headers.set("Retry-After", String(retryAfter));
      return res;
    }

    const body = await request.json();
    const parsed = seedBenchmarkSchema.parse(body);

    const result = await seedBenchmarkDataset(parsed.datasetSize);

    await prisma.auditLog.create({
      data: {
        entityType: "BenchmarkCatalog",
        entityId: String(parsed.datasetSize),
        action: "BENCHMARK_DATASET_SEEDED",
        actorId: actor.id,
        reason: `Verified isolated ${parsed.datasetSize}-row benchmark table (${result.rowCount} rows)`,
      },
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
