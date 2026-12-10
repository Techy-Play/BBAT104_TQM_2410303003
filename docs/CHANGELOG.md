# Changelog — StockFlow

All notable milestones and verified changes are documented in this file.

## [0.6.0] — Milestone 6: Live Dashboard Analytics, Reports/Exports & TQM Hub (2026-12-10)
### Added
- **Live Dashboard Recharts Analytics** ([src/server/analytics.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/analytics.ts), [src/components/dashboard-analytics.tsx](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/components/dashboard-analytics.tsx)): Replaced summary-only `/` view with genuine PostgreSQL-backed 30-day Inbound vs. Outbound movement trend charts, Global WAC category valuation bar chart, real 30-day inventory turnover ratio, fast/slow-moving SKU rankings (`ISSUE_OUT`), low-stock watchlist, and recent immutable ledger movements.
- **Operational Reports & CSV/XLSX/PDF Exports** ([src/server/reports.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/reports.ts), [src/lib/export-utils.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/lib/export-utils.ts), `/reports`, `/api/reports`): 6 interactive filtered reports (`stock`, `valuation`, `movements`, `low_stock`, `purchases`, `user_activity`) with `exceljs` XLSX + `jspdf-autotable` PDF + UTF-8 BOM CSV exports, OWASP spreadsheet formula-injection sanitization, `AuditLog(REPORT_EXPORTED)`, and strict server-side `REPORTS_EXPORT` RBAC blocking `STOREKEEPER` (`403` + `AUTH_DENIED`) per `DEC-21`.
- **In-App TQM & Quality Assurance Hub** ([src/server/tqm.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/tqm.ts), `/tqm`, `/api/tqm/*`): Interactive House of Quality (`VOC -> CTQ`), FMEA + `S×O×D` RPN calculator (`1..10` validated), live Defect Checksheet + Recharts Pareto (80/20) + 4M Fishbone diagram strictly fed by real DB records (`DEC-22`), PDCA cycle tracker, and real-time TQM KPI strip (`runStockReconciliation`, 25K search benchmarks, GRN quality acceptance, and RBAC blocks).
- **Tests & Docs**: Added `tests/milestone6-exports-and-tqm.test.ts` and `tests/milestone6-reports-and-tqm.integration.test.ts`, created [docs/TQM_ANALYSIS.md](file:///c:/Users/Lokesh/Desktop/TQM/Project/docs/TQM_ANALYSIS.md), and recorded `DEC-21`/`DEC-22`.

## [0.5.0] — Milestone 5: Q13 Faster Search & Retrieval, Benchmarking & Loading UX (2026-12-10)
### Added
- **Q13 Optimized Search Engine** ([src/server/search.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/search.ts), [src/lib/explain-plan.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/lib/explain-plan.ts)): Single-pass SQL/CTE product search supporting SKU, barcode, name/description (`pg_trgm`), category, supplier, warehouse, stock status, created/updated date ranges, deterministic bidirectional sorting, `COUNT(*) OVER()`, batched hydration (zero N+1), and optional `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` inspection (`includePlan=1`).
- **Q13 Global Quick Search (`Ctrl+K` / `Cmd+K`)** ([src/components/quick-search.tsx](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/components/quick-search.tsx), `/api/search/quick`, Dashboard card): Debounced multi-entity search across Products, Suppliers, Warehouses, POs, and GRNs with keyboard navigation, spinner, empty state, error/retry state, and live `dbMs` / `apiMs` / `clientMs` badges.
- **Saved Search Presets (`PROPOSED`)** (`/api/search/presets`): User-scoped filter/sort preset persistence explicitly labeled **`PROPOSED` — awaiting instructor confirmation** per `DEC-11`.
- **Isolated `1K` / `10K` / `25K` Benchmark Lab** ([src/server/benchmarks.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/benchmarks.ts), [prisma/seed-benchmarks.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/prisma/seed-benchmarks.ts), `/benchmarks`, `/api/benchmarks/*`): Idempotent seeding of 3 isolated datasets (`1,000`, `10,000`, `25,000` rows + PostgreSQL `ANALYZE`), side-by-side `INDEXED_BTREE_GIN` vs. `UNINDEXED_SEQ_SCAN` cold/warm execution (`min`/`avg`/`median`/`max` `dbMs`, `avgApiMs`, `avgClientMs`, and real `EXPLAIN ANALYZE` buffer/scan nodes), and documented measurements in [docs/PERFORMANCE_BENCHMARKS.md](file:///c:/Users/Lokesh/Desktop/TQM/Project/docs/PERFORMANCE_BENCHMARKS.md).
- **Consistent Loading & Feedback System**: Next.js `loading.tsx` structural route skeletons across all 9 `(dashboard)` routes, top route-transition progress indicator, `TableSkeleton`, `InlineErrorState` with retry, `EmptyState`, `LoadingButton` duplicate-submission guards across all operational workspaces, and `prefers-reduced-motion` accessibility CSS.
- **Automated Tests**: Added `tests/milestone5-loading-and-presets.test.ts` and `tests/milestone5-q13-search-and-benchmarks.integration.test.ts`.

## [0.4.0] — Milestone 4: Procurement, GRN, Global WAC & Warehouse Transfers (2026-12-10)
### Added
- Prisma migration `20261210171200_milestone4_procurement_grn_transfers` adding `ExcessDecision`/`DefectDecision` enums, idempotency keys on PR/PO/Transfer dispatch & receipt, and `CHECK` constraints for GRN & Transfer bounds.
- Procurement & GRN Engine (`src/server/procurement.ts`) implementing PR creation/approval + atomic PR-to-PO conversion, PO preparation (blocking inactive suppliers/products) + Admin-only PO approval, partial GRNs with `PurchaseOrder`/`PurchaseOrderItem` row locking, duplicate GRN & over-receiving prevention, `Product` row-locked Global WAC updates strictly on confirmed accepted/approved-excess quantities, and supervisory discrepancy verification with `DefectLog` capture.
- Inter-Warehouse Transfer Engine (`src/server/transfers.ts`) implementing 4-stage transfer lifecycle (`REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED / RECEIVED_WITH_DISCREPANCY`), source stock rollback on insufficient stock, in-transit valuation tracking, destination receipt with `TRANSIT_LOSS` audit movement & `DefectLog`, and full ledger reconciliation.
- API routes (`/api/purchases/*`, `/api/receiving/*`, `/api/warehouses/transfers/*`) and UI pages (`/purchases`, `/receiving`, `/warehouses`), plus live On-Hand vs. In-Transit valuation cards on `/` Workspace Overview.
- Milestone 4 integration test suite (`tests/milestone4-procurement-and-transfers.integration.test.ts`).

## [0.3.0] — Milestone 3: Products, Suppliers & Atomic Stock Operations (2026-12-10)
### Added
- Prisma migration `20261210125500_milestone3_issue_approvals_and_idempotency` adding threshold-governed `MaterialIssue` approval (`PENDING_APPROVAL`/`COMPLETED`/`REJECTED`), `SystemSetting.issueQtyThreshold` / `issueValueThreshold`, and unique `idempotencyKey` on `StockAdjustment` and `StockTransfer`.
- Atomic Stock Engine (`src/server/stock-engine.ts`) with deterministic `(warehouseId, productId)` lock ordering, concurrent-safe missing-row creation (`INSERT ... ON CONFLICT DO NOTHING`), parameterized `SELECT ... FOR UPDATE`, non-negative stock enforcement, and immutable `StockMovement` persistence inside the same `$transaction`.
- Product Master (`/products`, `/api/products`) with single optional `OPENING_STOCK` initialization, duplicate SKU/barcode protection, edit-time stock lock, deactivation-only history preservation, and live DB/API/Client search timings.
- Supplier Management (`/suppliers`, `/api/suppliers`) with contact/lead-time CRUD, deactivation guard, preferred product linkage, and GRN acceptance metrics.
- Inventory Operations (`/inventory`, `/api/inventory/*`) covering threshold-governed Material Issues + universal no-self-approval, Issue-linked Material Returns, two-tier threshold Stock Adjustments (`IM` vs mandatory `ADMIN`), immutable Movement Ledger, and 11-movement-type Stock Reconciliation (`src/server/reconciliation.ts`).
- Seeded 12 realistic catalog items with `OPENING_STOCK` movements (`prisma/seed.ts`) and added `docs/TEST_PLAN.md` plus Phase 3B/3C/3D integration tests.

## [0.2.0] — Milestone 2: Foundation, Prisma Schema, Auth.js & RBAC (2026-12-10)
### Added
- Next.js App Router + TypeScript (`strict: true`) + Tailwind CSS v4 + ESLint + Vitest foundation.
- Full 31-model Prisma schema (`prisma/schema.prisma`) and Neon PostgreSQL initial migration (`20261210123617_init`) including `pg_trgm` extension, `GIN` trigram indexes, and DB `CHECK` constraints.
- Auth.js (NextAuth v5) Credentials + JWT authentication with `bcryptjs`, `tokenVersion` session revocation safeguards, sliding-window rate limiting, and `AuditLog(AUTH_DENIED)` logging.
- Server-side RBAC matrix (`src/lib/rbac.ts`) and `assertNotSelfApproval()` guard.
- Idempotent seed script (`prisma/seed.ts`) creating 4 independent demo accounts (`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, `STOREKEEPER`), global `SystemSetting` (`INR ₹`, 25 units, ₹10,000), 3 warehouses + bin locations, 5 categories, 3 suppliers, and baseline FMEA items.
- Enterprise workspace shell (`light` default + optional `dark` theme, collapsible sidebar, toast system), `/login` page with clearly labeled academic dummy credentials, `/` workspace overview, and `/admin` RBAC & settings console.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) and 13 automated unit + Neon DB integration tests (`tests/`).

## [0.1.0] — Milestone 1: Discovery, Architecture & Database Design (2026-12-10)
### Added
- Initialized Git repository on `main` and `develop` connected via SSH to `Techy-Play/BBAT104_TQM_2410303003`.
- Consolidated `REQUIREMENTS_REGISTER.md`, `ASSUMPTIONS_AND_DECISIONS.md` (`DEC-01`–`DEC-20`), `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, and `WORKFLOWS.md`.
