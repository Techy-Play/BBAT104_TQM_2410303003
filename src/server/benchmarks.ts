import { type BenchmarkSearchMethod, Prisma } from "@prisma/client";
import { extractPostgresPlanSummary } from "@/lib/explain-plan";
import { prisma } from "@/lib/prisma";

export type BenchmarkDatasetSize = 1000 | 10000 | 25000;
export type BenchmarkFilterProfile =
  | "NAME_SUBSTRING"
  | "SKU_EXACT"
  | "CATEGORY_AND_PRICE";

const TABLE_MAP: Record<BenchmarkDatasetSize, string> = {
  1000: "benchmark_catalog_1k",
  10000: "benchmark_catalog_10k",
  25000: "benchmark_catalog_25k",
};

const CATEGORIES = ["ELEC", "MECH", "PACK", "SAFE", "CONS"] as const;
const NOUNS = [
  "Proximity Sensor",
  "Ball Bearing",
  "Hydraulic Valve",
  "Corrugated Carton",
  "Safety Helmet",
  "Relay Module",
  "Clamp Multimeter",
  "Flange Bolt",
  "Shaft Coupling",
  "Strapping Roll",
] as const;

export async function getBenchmarkDatasetStatus() {
  const [c1k, c10k, c25k] = await Promise.all([
    prisma.benchmarkCatalog1k.count(),
    prisma.benchmarkCatalog10k.count(),
    prisma.benchmarkCatalog25k.count(),
  ]);

  return {
    1000: c1k,
    10000: c10k,
    25000: c25k,
  };
}

function buildSeedRows(size: BenchmarkDatasetSize, startIdx: number, count: number) {
  const rows = [];
  const prefix = size === 1000 ? "BM1K" : size === 10000 ? "BM10K" : "BM25K";

  for (let i = startIdx; i < startIdx + count; i++) {
    const seq = String(i + 1).padStart(5, "0");
    const cat = CATEGORIES[i % CATEGORIES.length]!;
    const noun = NOUNS[i % NOUNS.length]!;
    const sku = `${prefix}-${seq}`;
    const barcode = `89${size === 1000 ? "1" : size === 10000 ? "2" : "3"}${seq.padStart(10, "0")}`;
    const name = `Industrial ${noun} Series-${(i % 250) + 1} (${cat})`;
    const cost = Number((45 + ((i * 37) % 4500) + ((i % 9) * 0.5)).toFixed(2));
    rows.push({
      skuIndexed: sku,
      skuPlain: sku,
      barcodeIndexed: barcode,
      barcodePlain: barcode,
      nameIndexed: name,
      namePlain: name,
      categoryCodeIndexed: cat,
      categoryCodePlain: cat,
      costPriceIndexed: cost,
      costPricePlain: cost,
      stockQty: (i * 13) % 300,
      status: i % 15 === 0 ? "INACTIVE" : "ACTIVE",
    });
  }
  return rows;
}

/**
 * Idempotently populates an isolated benchmark table (1k, 10k, or 25k rows)
 * and runs PostgreSQL ANALYZE so query planner statistics are up to date.
 */
export async function seedBenchmarkDataset(size: BenchmarkDatasetSize): Promise<{
  datasetSize: BenchmarkDatasetSize;
  rowCount: number;
  seededNow: boolean;
}> {
  const batchSize = 2500;

  const existing =
    size === 1000
      ? await prisma.benchmarkCatalog1k.count()
      : size === 10000
        ? await prisma.benchmarkCatalog10k.count()
        : await prisma.benchmarkCatalog25k.count();

  if (existing >= size) {
    return { datasetSize: size, rowCount: existing, seededNow: false };
  }

  for (let offset = existing; offset < size; offset += batchSize) {
    const chunkCount = Math.min(batchSize, size - offset);
    const data = buildSeedRows(size, offset, chunkCount);
    if (size === 1000) {
      await prisma.benchmarkCatalog1k.createMany({ data, skipDuplicates: true });
    } else if (size === 10000) {
      await prisma.benchmarkCatalog10k.createMany({ data, skipDuplicates: true });
    } else {
      await prisma.benchmarkCatalog25k.createMany({ data, skipDuplicates: true });
    }
  }

  // Refresh planner statistics so PostgreSQL selects GIN/BTREE indexes accurately
  const tableName = TABLE_MAP[size];
  await prisma.$executeRawUnsafe(`ANALYZE "${tableName}";`);

  const finalCount =
    size === 1000
      ? await prisma.benchmarkCatalog1k.count()
      : size === 10000
        ? await prisma.benchmarkCatalog10k.count()
        : await prisma.benchmarkCatalog25k.count();

  return { datasetSize: size, rowCount: finalCount, seededNow: true };
}

function buildBenchmarkQuerySql(
  size: BenchmarkDatasetSize,
  searchMethod: BenchmarkSearchMethod,
  filterProfile: BenchmarkFilterProfile,
  queryText: string,
): Prisma.Sql {
  const tableIdent = Prisma.raw(`"${TABLE_MAP[size]}"`);
  const useIndexed = searchMethod === "INDEXED_BTREE_GIN";

  const skuCol = Prisma.raw(useIndexed ? `"skuIndexed"` : `"skuPlain"`);
  const nameCol = Prisma.raw(useIndexed ? `"nameIndexed"` : `"namePlain"`);
  const catCol = Prisma.raw(useIndexed ? `"categoryCodeIndexed"` : `"categoryCodePlain"`);
  const costCol = Prisma.raw(useIndexed ? `"costPriceIndexed"` : `"costPricePlain"`);

  const trimmed = queryText.trim();

  if (filterProfile === "SKU_EXACT") {
    const targetSku = trimmed || `${size === 1000 ? "BM1K" : size === 10000 ? "BM10K" : "BM25K"}-00420`;
    return Prisma.sql`
      SELECT "id", ${skuCol} AS sku, ${nameCol} AS name, ${catCol} AS category, ${costCol} AS cost, "stockQty"
      FROM ${tableIdent}
      WHERE ${skuCol} = ${targetSku}
      LIMIT 50
    `;
  }

  if (filterProfile === "CATEGORY_AND_PRICE") {
    const cat = CATEGORIES.includes(trimmed.toUpperCase() as (typeof CATEGORIES)[number])
      ? trimmed.toUpperCase()
      : "ELEC";
    return Prisma.sql`
      SELECT "id", ${skuCol} AS sku, ${nameCol} AS name, ${catCol} AS category, ${costCol} AS cost, "stockQty"
      FROM ${tableIdent}
      WHERE ${catCol} = ${cat} AND ${costCol} BETWEEN 500 AND 1500
      ORDER BY ${costCol} ASC
      LIMIT 50
    `;
  }

  // NAME_SUBSTRING (uses GIN gin_trgm_ops when indexed vs Seq Scan when plain)
  const pattern = `%${trimmed || "Proximity Sensor"}%`;
  return Prisma.sql`
    SELECT "id", ${skuCol} AS sku, ${nameCol} AS name, ${catCol} AS category, ${costCol} AS cost, "stockQty"
    FROM ${tableIdent}
    WHERE ${nameCol} ILIKE ${pattern}
    LIMIT 50
  `;
}

function computeStats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = sorted.length > 0 ? sum / sorted.length : 0;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length === 0
      ? 0
      : sorted.length % 2 === 0
        ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
        : (sorted[mid] ?? 0);

  return {
    min: Number(min.toFixed(2)),
    avg: Number(avg.toFixed(2)),
    median: Number(median.toFixed(2)),
    max: Number(max.toFixed(2)),
  };
}

export async function executeIsolatedBenchmark(
  actorId: string,
  input: {
    datasetSize: BenchmarkDatasetSize;
    searchMethod: BenchmarkSearchMethod;
    filterProfile: BenchmarkFilterProfile;
    queryText: string;
    iterations: number;
    isWarmRun: boolean;
    apiStartMs?: number;
  },
) {
  const apiStart = input.apiStartMs ?? performance.now();
  const counts = await getBenchmarkDatasetStatus();
  if (counts[input.datasetSize] < input.datasetSize) {
    throw new Error(
      `Benchmark dataset ${input.datasetSize} is not seeded yet (${counts[input.datasetSize]} rows). Seed it first.`,
    );
  }

  const querySql = buildBenchmarkQuerySql(
    input.datasetSize,
    input.searchMethod,
    input.filterProfile,
    input.queryText,
  );

  // Warm-up execution (excluded from measured iterations when isWarmRun = true)
  if (input.isWarmRun) {
    await prisma.$queryRaw(querySql);
  }

  const dbTimings: number[] = [];
  let resultCount = 0;

  for (let i = 0; i < input.iterations; i++) {
    const t0 = performance.now();
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(querySql);
    const elapsed = performance.now() - t0;
    dbTimings.push(elapsed);
    resultCount = rows.length;
  }

  // Real EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) query plan inspection
  const explainSql = Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${querySql}`;
  const explainRows = await prisma.$queryRaw<Array<{ "QUERY PLAN": unknown }>>(explainSql);
  const queryPlan = extractPostgresPlanSummary(explainRows[0]?.["QUERY PLAN"]);

  const stats = computeStats(dbTimings);
  const totalApiPerIter = Number(
    ((performance.now() - apiStart) / Math.max(1, input.iterations)).toFixed(2),
  );

  const saved = await prisma.performanceBenchmark.create({
    data: {
      datasetSize: input.datasetSize,
      searchMethod: input.searchMethod,
      filterProfile: input.filterProfile,
      queryText: input.queryText || "(default profile)",
      iterations: input.iterations,
      isWarmRun: input.isWarmRun,
      resultCount,
      minDbMs: stats.min,
      avgDbMs: stats.avg,
      medianDbMs: stats.median,
      maxDbMs: stats.max,
      avgApiMs: Math.max(stats.avg, totalApiPerIter),
      avgClientMs: 0,
      executedById: actorId,
    },
  });

  return {
    benchmark: saved,
    iterationDbTimingsMs: dbTimings.map((d) => Number(d.toFixed(2))),
    queryPlan,
  };
}

export async function recordBenchmarkClientTiming(
  benchmarkId: string,
  executedById: string,
  clientMs: number,
) {
  return prisma.performanceBenchmark.updateMany({
    where: { id: benchmarkId, executedById },
    data: { avgClientMs: Number(clientMs.toFixed(2)) },
  });
}
