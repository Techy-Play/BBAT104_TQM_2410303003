import { redirect } from "next/navigation";
import {
  BenchmarksWorkspace,
  type BenchmarkRunRow,
} from "@/components/benchmarks-workspace";
import { ForbiddenCard } from "@/components/forbidden-card";
import { AuthError, ForbiddenError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { getBenchmarkDatasetStatus } from "@/server/benchmarks";

export const dynamic = "force-dynamic";

export default async function BenchmarksPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "PAGE /benchmarks",
    });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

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

  const initialRuns: BenchmarkRunRow[] = runs.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <BenchmarksWorkspace
      userRole={actor.role}
      permissions={actor.permissions}
      initialDatasets={datasets}
      initialRuns={initialRuns}
    />
  );
}
