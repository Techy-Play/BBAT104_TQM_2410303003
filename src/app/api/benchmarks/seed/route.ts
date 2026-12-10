import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, seedBenchmarkSchema } from "@/lib/validations";
import { seedBenchmarkDataset } from "@/server/benchmarks";

export async function POST(request: Request) {
  try {
    // Only Admin or Inventory Manager can seed isolated benchmark tables
    const actor = await requireAuth(PERMISSIONS.PRODUCT_WRITE, {
      resource: "POST /api/benchmarks/seed",
    });

    const limit = checkRateLimit(`bench-seed:${actor.id}`, 6, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Rate limit exceeded for benchmark seeding.", 429);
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
