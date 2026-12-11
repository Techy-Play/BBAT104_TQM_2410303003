# Performance Benchmarks — Q13 Faster Search & Retrieval

**Course**: BBAT104 – Fundamentals of Total Quality Management  
**Assigned Quality Goal**: Q13 – Faster Search & Retrieval  
**Benchmark Timestamp (UTC)**: `2026-12-10T17:38:54.255Z`  
**Database Engine**: Neon PostgreSQL (`ap-southeast-1` pooler) with `pg_trgm` extension + `ANALYZE` statistics refreshed  
**Measurement Script**: Reproducible isolated benchmark execution (`executeIsolatedBenchmark` in [src/server/benchmarks.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/benchmarks.ts))

---

## 1. Measurement Methodology & Integrity Rules

Every number reported in this document was **directly observed** from real PostgreSQL queries executed against Neon and measured via `performance.now()` plus PostgreSQL `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. No numbers are fabricated, extrapolated, or simulated.

Three distinct timing layers are kept strictly separated:
1. **PostgreSQL Engine Execution (`executionTimeMs`)**: Server-side query execution inside PostgreSQL as reported by `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` (zero network RTT included), along with `sharedHitBlocks` / `sharedReadBlocks` and chosen scan/index nodes.
2. **Application DB Query Time (`minDbMs`, `avgDbMs`, `medianDbMs`, `maxDbMs`)**: Measured around `prisma.$queryRaw(...)` on the Node.js application server via `performance.now()`. In cloud deployment (local Node.js -> Neon Singapore pooler), this includes PostgreSQL engine time **plus** ~100 ms TLS/network round-trip time per query.
3. **API / Handler Time (`avgApiMs`)**: Full server-side execution time per iteration including dataset validation, warm-up/query execution, `EXPLAIN (ANALYZE, BUFFERS)` inspection, and `PerformanceBenchmark` persistence. *(Browser-side `clientMs` is measured independently via `performance.now()` around `fetch()` on `/products`, `/benchmarks`, and Quick Search and stored via `PATCH /api/benchmarks/[id]/client-timing`.)*

### Isolation Policy (`DEC-12` & `DEC-20`)
Unindexed sequential scans and synthetic bulk rows are **never** run against live operational tables (`Product`, `StockBalance`, `StockMovement`). All scaling tests execute against three scale-isolated benchmark tables containing paired indexed (`skuIndexed`, `nameIndexed` with `gin_trgm_ops`, `categoryCodeIndexed`, `costPriceIndexed`) and unindexed (`skuPlain`, `namePlain`, `categoryCodePlain`, `costPricePlain`) columns on identical rows:
- `benchmark_catalog_1k`: **1,000 rows**
- `benchmark_catalog_10k`: **10,000 rows**
- `benchmark_catalog_25k`: **25,000 rows**

---

## 2. Cold vs. Warm Execution & Caching Effects

Each scenario was tested under two controlled modes:
- **Cold Run (`isWarmRun = false`, `iterations = 1`)**: First execution without a preceding unmeasured warm-up query. Observed Node `dbMs` ranged from **194.77 ms – 211.32 ms** and `avgApiMs` from **503.15 ms – 618.80 ms** due to TLS connection/pool warm-up and initial Neon execution routing.
- **Warm Run (`isWarmRun = true`, `iterations = 10`)**: Executes one unmeasured warm-up query before timing 10 consecutive iterations. Observed `medianDbMs` dropped ~50% across all runs to **99.72 ms – 109.97 ms** (consistent with the pooled network RTT floor), and PostgreSQL buffer cache hits showed `sharedReadBlocks = 0` (100% shared buffer hits on repeated reads).

---

## 3. Isolated Benchmark Matrix (`1,000`, `10,000`, and `25,000` Rows)

### 3.1 PostgreSQL Engine Execution & Access Plan Comparison (Warm Runs, `iterations = 10`)

| Dataset Scale | Filter Profile & Query | Unindexed Plan (`UNINDEXED_SEQ_SCAN`) | Unindexed Engine Time (`executionTimeMs`) | Unindexed Buffer Hits (`sharedHitBlocks`) | Indexed Plan (`INDEXED_BTREE_GIN`) | Index Used | Indexed Engine Time (`executionTimeMs`) | Indexed Buffer Hits (`sharedHitBlocks`) | Engine Speedup (Index vs Seq) |
| :--- | :--- | :--- | ---: | ---: | :--- | :--- | ---: | ---: | ---: |
| **1,000 rows** | `NAME_SUBSTRING` (`"Series-249"`, `n=4`) | `Seq Scan` | 0.695 ms | 27 | `Seq Scan` *(CBO choice for 27 pages)* | `—` | 0.453 ms | 27 | 1.53x *(CBO bypasses GIN at 1K)* |
| **1,000 rows** | `SKU_EXACT` (`"BM1K-00950"`, `n=1`) | `Seq Scan` | 0.129 ms | 27 | `Index Scan` | `benchmark_catalog_1k_skuIndexed_key` | **0.048 ms** | **3** | **2.69x** (9.0x fewer pages) |
| **1,000 rows** | `CATEGORY_AND_PRICE` (`"ELEC"`, `n=45`) | `Sort -> Seq Scan` | 0.276 ms | 27 | `Sort -> Bitmap Heap/Index Scan` | `benchmark_catalog_1k_categoryCodeIndexed_idx` | **0.193 ms** | 28 | **1.43x** |
| **10,000 rows** | `NAME_SUBSTRING` (`"Series-249"`, `n=40`) | `Seq Scan` | 3.970 ms | 270 | `Bitmap Heap/Index Scan` | `benchmark_catalog_10k_nameIndexed_trgm_idx` | **0.407 ms** | **77** | **9.75x** (3.5x fewer pages) |
| **10,000 rows** | `SKU_EXACT` (`"BM10K-09500"`, `n=1`) | `Seq Scan` | 0.730 ms | 270 | `Index Scan` | `benchmark_catalog_10k_skuIndexed_key` | **0.048 ms** | **3** | **15.21x** (90x fewer pages) |
| **10,000 rows** | `CATEGORY_AND_PRICE` (`"ELEC"`, `n=50`) | `Sort -> Seq Scan` | 1.764 ms | 270 | `Index Scan` | `benchmark_catalog_10k_costPriceIndexed_idx` | **0.231 ms** | 255 | **7.64x** |
| **25,000 rows** | `NAME_SUBSTRING` (`"Series-249"`, `n=50`) | `Seq Scan` | 5.030 ms | 338 | `Bitmap Heap/Index Scan` | `benchmark_catalog_25k_nameIndexed_trgm_idx` | **0.641 ms** | **109** | **7.85x** (3.1x fewer pages) |
| **25,000 rows** | `SKU_EXACT` (`"BM25K-24500"`, `n=1`) | `Seq Scan` | 1.881 ms | 674 | `Index Scan` | `benchmark_catalog_25k_skuIndexed_key` | **0.045 ms** | **3** | **41.80x** (224.7x fewer pages) |
| **25,000 rows** | `CATEGORY_AND_PRICE` (`"ELEC"`, `n=50`) | `Sort -> Seq Scan` | 4.299 ms | 674 | `Index Scan` | `benchmark_catalog_25k_costPriceIndexed_idx` | **0.298 ms** | **260** | **14.43x** (2.6x fewer pages) |

### 3.2 Node-to-Neon Round-Trip Latency Summary (`dbMs` & `avgApiMs`)

*(All times in milliseconds measured via `performance.now()`. Warm runs report 10 measured iterations; Cold runs report 1 iteration.)*

| Scale | Profile | Method | Run Mode | Min DB (ms) | Avg DB (ms) | Median DB (ms) | Max DB (ms) | Avg API (ms) |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| 1,000 | `NAME_SUBSTRING` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 211.32 / 101.17 | 211.32 / 101.85 | 211.32 / 101.96 | 211.32 / 102.51 | 618.80 / 152.56 |
| 1,000 | `NAME_SUBSTRING` | `INDEXED_BTREE_GIN` | Cold / Warm | 204.88 / 100.37 | 204.88 / 103.22 | 204.88 / 102.40 | 204.88 / 107.53 | 615.07 / 134.34 |
| 1,000 | `SKU_EXACT` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 203.59 / 99.85 | 203.59 / 101.50 | 203.59 / 101.94 | 203.59 / 103.09 | 510.22 / 133.80 |
| 1,000 | `SKU_EXACT` | `INDEXED_BTREE_GIN` | Cold / Warm | 204.09 / 98.98 | 204.09 / 100.64 | 204.09 / 100.75 | 204.09 / 101.28 | 514.03 / 161.83 |
| 1,000 | `CATEGORY_AND_PRICE` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 194.77 / 100.44 | 194.77 / 101.77 | 194.77 / 101.55 | 194.77 / 104.01 | 583.97 / 152.41 |
| 1,000 | `CATEGORY_AND_PRICE` | `INDEXED_BTREE_GIN` | Cold / Warm | 204.12 / 101.48 | 204.12 / 108.13 | 204.12 / 101.81 | 204.12 / 162.69 | 512.26 / 139.43 |
| 10,000 | `NAME_SUBSTRING` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 205.06 / 104.25 | 205.06 / 108.76 | 205.06 / 106.00 | 205.06 / 126.70 | 509.96 / 170.58 |
| 10,000 | `NAME_SUBSTRING` | `INDEXED_BTREE_GIN` | Cold / Warm | 201.68 / 101.67 | 201.68 / 102.10 | 201.68 / 102.06 | 201.68 / 102.82 | 605.74 / 153.64 |
| 10,000 | `SKU_EXACT` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 204.98 / 102.13 | 204.98 / 102.60 | 204.98 / 102.68 | 204.98 / 102.93 | 517.88 / 133.54 |
| 10,000 | `SKU_EXACT` | `INDEXED_BTREE_GIN` | Cold / Warm | 207.20 / 101.31 | 207.20 / 102.72 | 207.20 / 102.09 | 207.20 / 108.77 | 515.71 / 133.26 |
| 10,000 | `CATEGORY_AND_PRICE` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 205.38 / 101.65 | 205.38 / 102.47 | 205.38 / 102.62 | 205.38 / 103.28 | 513.51 / 153.21 |
| 10,000 | `CATEGORY_AND_PRICE` | `INDEXED_BTREE_GIN` | Cold / Warm | 206.07 / 101.84 | 206.07 / 113.81 | 206.07 / 102.88 | 206.07 / 198.69 | 515.06 / 144.64 |
| 25,000 | `NAME_SUBSTRING` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 208.80 / 105.90 | 208.80 / 486.85 | 208.80 / 109.97 | 208.80 / 2006.66 | 517.56 / 518.58 |
| 25,000 | `NAME_SUBSTRING` | `INDEXED_BTREE_GIN` | Cold / Warm | 201.78 / 101.14 | 201.78 / 131.99 | 201.78 / 102.06 | 201.78 / 401.60 | 601.60 / 183.82 |
| 25,000 | `SKU_EXACT` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 205.02 / 103.39 | 205.02 / 103.89 | 205.02 / 103.74 | 205.02 / 105.34 | 513.64 / 135.17 |
| 25,000 | `SKU_EXACT` | `INDEXED_BTREE_GIN` | Cold / Warm | 200.49 / 99.22 | 200.49 / 99.74 | 200.49 / 99.72 | 200.49 / 100.15 | 503.15 / 149.67 |
| 25,000 | `CATEGORY_AND_PRICE` | `UNINDEXED_SEQ_SCAN` | Cold / Warm | 208.32 / 105.17 | 208.32 / 107.31 | 208.32 / 106.07 | 208.32 / 118.79 | 523.06 / 139.00 |
| 25,000 | `CATEGORY_AND_PRICE` | `INDEXED_BTREE_GIN` | Cold / Warm | 202.12 / 101.23 | 202.12 / 127.41 | 202.12 / 101.79 | 202.12 / 358.27 | 506.05 / 178.36 |

---

## 4. Key Analytical Observations

1. **Cost-Based Optimizer (CBO) Crossover Point**: At `1,000` rows (~27 heap pages), PostgreSQL intentionally prefers a sequential scan for `NAME_SUBSTRING` (`0.453 ms`) because the entire table fits in a handful of shared buffers. At `10,000` (`270` pages) and `25,000` (`338+` pages) rows, the optimizer crosses over cleanly to `benchmark_catalog_*_nameIndexed_trgm_idx` (`Bitmap Index Scan` via `pg_trgm` GIN), reducing PostgreSQL engine execution time by **9.75x at 10K** and **7.85x at 25K**.
2. **Tail Latency Stability at 25K**: On `25,000` rows (`NAME_SUBSTRING`), unindexed `Seq Scan` exhibited a warm tail spike up to **`2,006.66 ms` maxDB (`486.85 ms` avg)** vs. **`401.60 ms` maxDB (`131.99 ms` avg, `102.06 ms` median)** on the indexed GIN path.
3. **Exact SKU Lookup Page Reduction**: B-tree index lookup (`benchmark_catalog_25k_skuIndexed_key`) accessed only **3 shared buffer pages** vs. **674 pages** for sequential scan—delivering a **41.80x engine speedup** (`0.045 ms` vs. `1.881 ms`) that stays effectively constant `O(log N)` as data grows from 1K to 25K.
4. **Live Operational Catalog Behavior**: On the 12-row live `Product` table (`q = "Bolt"` via `searchProductsOptimized`), PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` reports `Limit -> Sort -> Seq Scan` in **`0.054 ms` engine execution (`2` shared hit blocks)**, illustrating why scale benchmarking against isolated 1K/10K/25K tables (`DEC-20`) is essential to demonstrate index scaling accurately.
