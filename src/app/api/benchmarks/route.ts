import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";
import { getBenchmarkDatasetStatus } from "@/server/benchmarks";

export async function GET() {
  try {
    await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "GET /api/benchmarks",
    });

    const [datasets, runs] = await Promise.all([
      getBenchmarkDatasetStatus(),
      prisma.performanceBenchmark.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          executedBy: { select: { id: true, name: true, role: true } },
        },
      }),
    ]);

    return NextResponse.json({
      datasets,
      runs: runs.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
