import { prisma } from "../src/lib/prisma";
import { seedBenchmarkDataset } from "../src/server/benchmarks";

async function main() {
  console.log("Seeding isolated Q13 benchmark tables (1K, 10K, 25K)...");
  for (const size of [1000, 10000, 25000] as const) {
    const res = await seedBenchmarkDataset(size);
    console.log(
      `  • benchmark_catalog_${size === 1000 ? "1k" : size === 10000 ? "10k" : "25k"}: ${res.rowCount} rows (${res.seededNow ? "newly seeded" : "already ready"})`,
    );
  }
  console.log("Isolated benchmark seeding complete.");
}

main()
  .catch((err) => {
    console.error("Benchmark seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
