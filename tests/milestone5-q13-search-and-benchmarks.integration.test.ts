import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  executeIsolatedBenchmark,
  getBenchmarkDatasetStatus,
  recordBenchmarkClientTiming,
} from "@/server/benchmarks";
import {
  explainProductSearchPlan,
  quickSearchGlobal,
  searchProductsOptimized,
} from "@/server/search";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)(
  "Milestone 5 — Q13 Search, Sorting, Quick Search & Isolated 1K/10K/25K Benchmarks",
  () => {
    const createdBenchmarkIds: string[] = [];
    const createdPresetIds: string[] = [];
    let imUserId!: string;
    let elecCatId!: string;

    beforeAll(async () => {
      const [im, elec] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { email: "inventory@stockflow.demo" } }),
        prisma.category.findUniqueOrThrow({ where: { code: "ELEC" } }),
      ]);
      imUserId = im.id;
      elecCatId = elec.id;
    });

    afterAll(async () => {
      if (createdBenchmarkIds.length > 0) {
        await prisma.performanceBenchmark.deleteMany({
          where: { id: { in: createdBenchmarkIds } },
        });
      }
      if (createdPresetIds.length > 0) {
        await prisma.savedSearchPreset.deleteMany({
          where: { id: { in: createdPresetIds } },
        });
      }
      await prisma.$disconnect();
    });

    it("filters products by SKU, barcode, category, stock status, and date ranges (Test 7)", async () => {
      const bySku = await searchProductsOptimized({ q: "EL-PROX-101" });
      expect(bySku.products.some((p) => p.sku === "EL-PROX-101")).toBe(true);
      expect(bySku.dbMs).toBeGreaterThan(0);

      const byBarcode = await searchProductsOptimized({ q: "8901001001011" });
      expect(byBarcode.products).toHaveLength(1);
      expect(byBarcode.products[0]?.sku).toBe("EL-PROX-101");

      const byCatAndStock = await searchProductsOptimized({
        categoryId: elecCatId,
        stockStatus: "IN_STOCK",
      });
      expect(byCatAndStock.products.length).toBeGreaterThan(0);
      expect(byCatAndStock.products.every((p) => p.category.id === elecCatId)).toBe(true);
      expect(byCatAndStock.products.every((p) => p.stockState === "IN_STOCK")).toBe(true);

      const todayIso = new Date().toISOString().slice(0, 10);
      const byDate = await searchProductsOptimized({
        createdFrom: "2025-01-01",
        createdTo: todayIso,
      });
      expect(byDate.pagination.total).toBeGreaterThanOrEqual(12);
    });

    it("sorts products accurately in both ASC and DESC directions across quantity, price, and name (Test 8)", async () => {
      const [qtyAsc, qtyDesc, nameAsc, priceDesc] = await Promise.all([
        searchProductsOptimized({ sortBy: "quantity", sortOrder: "asc", pageSize: 20 }),
        searchProductsOptimized({ sortBy: "quantity", sortOrder: "desc", pageSize: 20 }),
        searchProductsOptimized({ sortBy: "name", sortOrder: "asc", pageSize: 20 }),
        searchProductsOptimized({ sortBy: "sellingPrice", sortOrder: "desc", pageSize: 20 }),
      ]);

      const ascQtys = qtyAsc.products.map((p) => p.totalOnHand);
      const descQtys = qtyDesc.products.map((p) => p.totalOnHand);
      expect(ascQtys).toEqual([...ascQtys].sort((a, b) => a - b));
      expect(descQtys).toEqual([...descQtys].sort((a, b) => b - a));

      const names = nameAsc.products.map((p) => p.name);
      expect(names[0]!.localeCompare(names[names.length - 1]!)).toBeLessThanOrEqual(0);

      const prices = priceDesc.products.map((p) => p.sellingPrice);
      expect(prices).toEqual([...prices].sort((a, b) => b - a));
    });

    it("executes global quick search and PostgreSQL EXPLAIN plan inspection", async () => {
      const quick = await quickSearchGlobal("Proximity");
      expect(quick.totalCount).toBeGreaterThanOrEqual(1);
      expect(quick.results.products[0]?.href).toContain("/products?q=");
      expect(quick.dbMs).toBeGreaterThan(0);

      const plan = await explainProductSearchPlan({ q: "Proximity" });
      expect(plan.executionTimeMs).toBeGreaterThan(0);
      expect(plan.scanNodes.length).toBeGreaterThan(0);
    });

    it("persists and deletes user-scoped SavedSearchPreset (PROPOSED 5th feature)", async () => {
      const preset = await prisma.savedSearchPreset.create({
        data: {
          userId: imUserId,
          name: "Test Q13 Preset",
          filtersJson: { stockStatus: "LOW_STOCK" },
          sortBy: "quantity",
          sortOrder: "asc",
        },
      });
      createdPresetIds.push(preset.id);

      const found = await prisma.savedSearchPreset.findMany({
        where: { userId: imUserId, id: preset.id },
      });
      expect(found).toHaveLength(1);
      expect(found[0]?.name).toBe("Test Q13 Preset");
    });

    it("runs isolated 1K/10K/25K benchmarks comparing indexed vs. unindexed scans with real latency stats (Test 9)", async () => {
      const datasets = await getBenchmarkDatasetStatus();
      expect(datasets[1000]).toBe(1000);
      expect(datasets[10000]).toBe(10000);
      expect(datasets[25000]).toBe(25000);

      const indexedRun = await executeIsolatedBenchmark(imUserId, {
        datasetSize: 25000,
        searchMethod: "INDEXED_BTREE_GIN",
        filterProfile: "SKU_EXACT",
        queryText: "BM25K-00420",
        iterations: 3,
        isWarmRun: true,
      });
      createdBenchmarkIds.push(indexedRun.benchmark.id);

      const unindexedRun = await executeIsolatedBenchmark(imUserId, {
        datasetSize: 25000,
        searchMethod: "UNINDEXED_SEQ_SCAN",
        filterProfile: "SKU_EXACT",
        queryText: "BM25K-00420",
        iterations: 3,
        isWarmRun: true,
      });
      createdBenchmarkIds.push(unindexedRun.benchmark.id);

      // Verify real PostgreSQL planner behavior
      expect(indexedRun.queryPlan.indexNames.length).toBeGreaterThan(0);
      expect(unindexedRun.queryPlan.indexNames).toHaveLength(0);
      expect(unindexedRun.queryPlan.scanNodes).toContain("Seq Scan");

      // Verify exact latency statistical invariants
      for (const run of [indexedRun, unindexedRun]) {
        const b = run.benchmark;
        expect(b.resultCount).toBe(1);
        expect(b.minDbMs).toBeGreaterThan(0);
        expect(b.minDbMs).toBeLessThanOrEqual(b.medianDbMs);
        expect(b.medianDbMs).toBeLessThanOrEqual(b.maxDbMs);
        expect(b.minDbMs).toBeLessThanOrEqual(b.avgDbMs);
        expect(b.avgDbMs).toBeLessThanOrEqual(b.maxDbMs);
      }

      // Verify client timing update works
      await recordBenchmarkClientTiming(indexedRun.benchmark.id, imUserId, 142.5);
      const updated = await prisma.performanceBenchmark.findUniqueOrThrow({
        where: { id: indexedRun.benchmark.id },
      });
      expect(updated.avgClientMs).toBe(142.5);
    });
  },
);
