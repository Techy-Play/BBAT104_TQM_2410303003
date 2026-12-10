import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractPostgresPlanSummary } from "@/lib/explain-plan";
import {
  createSearchPresetSchema,
  runBenchmarkSchema,
  seedBenchmarkSchema,
} from "@/lib/validations";

describe("Milestone 5 — Q13 Validation, EXPLAIN Parser & Loading System Coverage", () => {
  it("validates Saved Search Preset and Benchmark Zod schemas", () => {
    const validPreset = createSearchPresetSchema.safeParse({
      name: "Low Stock Electronics",
      filtersJson: { stockStatus: "LOW_STOCK", q: "Sensor" },
      sortBy: "quantity",
      sortOrder: "asc",
    });
    expect(validPreset.success).toBe(true);

    const invalidPreset = createSearchPresetSchema.safeParse({
      name: "A",
      filtersJson: {},
      sortBy: "invalidCol",
      sortOrder: "asc",
    });
    expect(invalidPreset.success).toBe(false);

    expect(seedBenchmarkSchema.safeParse({ datasetSize: 25000 }).success).toBe(true);
    expect(seedBenchmarkSchema.safeParse({ datasetSize: 5000 }).success).toBe(false);

    const bench = runBenchmarkSchema.safeParse({
      datasetSize: 10000,
      searchMethod: "INDEXED_BTREE_GIN",
      filterProfile: "NAME_SUBSTRING",
      queryText: "Proximity",
      iterations: 5,
      isWarmRun: true,
    });
    expect(bench.success).toBe(true);
  });

  it("extracts nested scan nodes and index names from PostgreSQL EXPLAIN JSON", () => {
    const mockExplain = [
      {
        "Planning Time": 0.42,
        "Execution Time": 1.35,
        Plan: {
          "Node Type": "Limit",
          "Shared Hit Blocks": 12,
          "Shared Read Blocks": 0,
          Plans: [
            {
              "Node Type": "Bitmap Heap Scan",
              Plans: [
                {
                  "Node Type": "Bitmap Index Scan",
                  "Index Name": "benchmark_catalog_25k_nameIndexed_trgm_idx",
                },
              ],
            },
          ],
        },
      },
    ];

    const summary = extractPostgresPlanSummary(mockExplain);
    expect(summary.topNodeType).toBe("Limit");
    expect(summary.scanNodes).toContain("Bitmap Heap Scan");
    expect(summary.scanNodes).toContain("Bitmap Index Scan");
    expect(summary.indexNames).toEqual(["benchmark_catalog_25k_nameIndexed_trgm_idx"]);
    expect(summary.executionTimeMs).toBe(1.35);
    expect(summary.sharedHitBlocks).toBe(12);
  });

  it("provides loading.tsx route skeletons and reduced-motion accessibility CSS", () => {
    const appDir = path.resolve(process.cwd(), "src/app/(dashboard)");
    const expectedLoadingRoutes = [
      "loading.tsx",
      "products/loading.tsx",
      "suppliers/loading.tsx",
      "purchases/loading.tsx",
      "receiving/loading.tsx",
      "inventory/loading.tsx",
      "warehouses/loading.tsx",
      "benchmarks/loading.tsx",
      "admin/loading.tsx",
    ];

    for (const rel of expectedLoadingRoutes) {
      const fullPath = path.join(appDir, rel);
      expect(fs.existsSync(fullPath)).toBe(true);
    }

    const globalsCss = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8",
    );
    expect(globalsCss).toContain("prefers-reduced-motion: reduce");
  });
});
