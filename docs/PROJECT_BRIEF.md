# Project Brief — StockFlow

**Course**: BBAT104 – Fundamentals of Total Quality Management  
**University**: Amrapali University  
**Student Roll Number**: `2410303003`  
**Project Name**: **StockFlow – Intelligent Inventory & Operations Management System**  
**Assigned Project**: Inventory Management System  
**Assigned Quality Goal**: **Q13 – Faster Search & Retrieval**  
**Repository**: `https://github.com/Techy-Play/BBAT104_TQM_2410303003`

---

## 1. Executive Summary

StockFlow is a multi-user, enterprise-grade inventory operations and Total Quality Management platform built with Next.js App Router, TypeScript (`strict: true`), Tailwind CSS, Prisma ORM, and Neon PostgreSQL. Rather than disconnected CRUD screens, every module connects through an **immutable, append-only stock movement ledger** (`StockMovement`), row-locked atomic PostgreSQL transactions, universal dual-control approval rules (`assertNotSelfApproval()`), and server-side Role-Based Access Control (`RBAC`).

---

## 2. Assigned Quality Objective — Q13: Faster Search & Retrieval

StockFlow implements and benchmarks the four officially assigned Q13 search features and records empirical measurements in milliseconds (`DB Query Time`, `API Response Time`, `Client Elapsed Time`, and PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` telemetry):

1. **Feature 1 — Advanced Search Filters**: Multi-criteria filtering by product name, SKU, barcode, category, supplier, warehouse, stock status (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`), lifecycle status, and created/updated date ranges.
2. **Feature 2 — Bi-Directional Multi-Column Sorting**: Deterministic database sorting (`ORDER BY ..., id ASC`) across product name, on-hand quantity, cost/WAC price, selling price, creation date, and updated date in both ascending and descending order.
3. **Feature 3 — Dashboard Quick Search (`Ctrl+K` / `Cmd+K`)**: Debounced global search overlay integrated into the header shell and dashboard overview across Products, Suppliers, Purchase Orders, GRNs, and Transfers with keyboard navigation and direct routing.
4. **Feature 4 — Database Query Optimization**: Composite `BTREE` indexes, PostgreSQL `pg_trgm` `GIN` trigram indexing on `Product.name`, selective field projection, single-pass CTE filtering with `COUNT(*) OVER()`, batched relation loading (zero N+1 queries), and live `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` inspection.

> [!NOTE]
> **Assigned Feature Count Discrepancy (`DEC-11` / `EXT-01`)**: Official Q13 guidelines state five features are required while listing only four in the allotment matrix. **Saved Search Presets** (`REQ-Q13-05`) is implemented as a **`PROPOSED` fifth feature awaiting instructor confirmation** and is explicitly badged as `PROPOSED` in the schema, UI, and documentation.

---

## 3. Core Business Modules

- **Dashboard & Analytics (`/`)**: Real-time active product count, separate On-Hand and In-Transit Global WAC valuations (`DEC-14`, `DEC-17`), Recharts 30-day stock movement trends, category valuations, 30-day inventory turnover ratio, fast/slow-moving SKUs, low-stock watchlist, and global quick search.
- **Product & Supplier Management (`/products`, `/suppliers`)**: Unique SKU/barcode duplicate prevention, single optional opening stock movement (`OPENING_STOCK`) at creation, permanently locked direct stock editing (`REJ-01`), lifecycle deactivation preserving history, and computed supplier GRN quality metrics.
- **Procurement & Goods Receiving (`/purchases`, `/receiving`)**: PR creation and approval, Admin-only PO approval (`DEC-04`), partial GRNs, split posting of `acceptedQty` vs. held `DISCREPANCY_PENDING` verification (`damaged`/`rejected`/`excess`) (`DEC-15`), idempotency keys preventing duplicate receiving, and row-locked Global WAC updates.
- **Inventory Operations & Multi-Warehouse Transfers (`/inventory`, `/warehouses`)**: Threshold-governed material issues, issue-linked material returns, two-tier threshold stock adjustments (`25` units / `₹10,000` configurable by `ADMIN` per `DEC-18`), four-stage inter-warehouse transfers (`REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED`) with explicit `TRANSIT_LOSS` reconciliation, and full ledger reconciliation.
- **Q13 Benchmark Lab (`/benchmarks`)**: Scale-isolated `1,000`, `10,000`, and `25,000` row tables (`DEC-20`) comparing `INDEXED_BTREE_GIN` vs. `UNINDEXED_SEQ_SCAN` across cold and warm runs with zero pollution of operational inventory tables.
- **Reports & Exports (`/reports`)**: Six server-filtered live reports with formula-injection-protected CSV/XLSX/PDF exports and `STOREKEEPER` view-only server enforcement (`DEC-21`).
- **TQM & Quality Assurance Hub (`/tqm`)**: House of Quality (`VOC -> CTQ`), interactive FMEA (`RPN = S × O × D`), live Defect Checksheet, Pareto (80/20), 4M Ishikawa Fishbone, PDCA cycle tracker, and real-time DB KPI strip (`DEC-22`).
- **Administration & Audit (`/admin`)**: User role management, session revocation (`tokenVersion` increment), governance thresholds, and full `AuditLog` inspection.

---

## 4. Empirical TQM & Evaluation Summary

- **Ledger Integrity**: Verified `0` reconciliation discrepancies (`SUM(quantityDelta) == StockBalance.quantityOnHand`) across all 11 `StockMovement` types including concurrent overlapping stock issues and failed multi-line rollback tests.
- **Q13 Measured Speedup**: On `25,000` isolated catalog rows, PostgreSQL engine execution improved **41.80x** for exact SKU lookups (`0.045 ms` / `3` shared buffer hits vs. `1.881 ms` / `674` shared hits) and **7.85x** for selective trigram substring matching (`0.641 ms` via `pg_trgm` GIN vs. `5.030 ms` sequential scan), recorded verbatim in [PERFORMANCE_BENCHMARKS.md](PERFORMANCE_BENCHMARKS.md).
