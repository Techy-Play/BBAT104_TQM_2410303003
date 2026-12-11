# Software Requirements Specification (SRS) — StockFlow

**Version**: `0.7.0`  
**Course**: BBAT104 – Fundamentals of Total Quality Management (Roll No. `2410303003`)  
**Quality Goal**: Q13 – Faster Search & Retrieval  
**Traceability Baseline**: Synchronized with [REQUIREMENTS_REGISTER.md](REQUIREMENTS_REGISTER.md) and [ASSUMPTIONS_AND_DECISIONS.md](ASSUMPTIONS_AND_DECISIONS.md) (`DEC-01`–`DEC-22`)

---

## 1. Introduction & System Scope

### 1.1 Purpose
This Software Requirements Specification defines the functional, non-functional, security, database, concurrency, Q13 search performance, and TQM requirements for **StockFlow**, a multi-user inventory operations web platform built with Next.js App Router, TypeScript (`strict: true`), Prisma ORM, and Neon PostgreSQL.

### 1.2 Scope
StockFlow replaces manual spreadsheets and fragmented CRUD forms with an integrated, ledger-backed operational workflow spanning catalog master data, vendor procurement, goods receiving, warehouse transfers, stock issues/returns/adjustments, Q13 search optimization & isolated benchmarking, operational exports, and live TQM quality tooling.

---

## 2. User Classes & Stakeholders

1. **Admin (`ADMIN`)**: User provisioning, RBAC governance, session revocation (`tokenVersion`), `SystemSetting` thresholds, PO approvals, high-impact adjustment approvals, and all operational modules.
2. **Inventory Manager (`INVENTORY_MANAGER`)**: Product catalog stewardship, warehouse stock visibility, normal stock adjustment approvals, large issue approvals, transfer approvals, GRN discrepancy verification, reconciliation, reporting exports, and TQM write access.
3. **Purchase Manager (`PURCHASE_MANAGER`)**: Supplier registration/lifecycle, PR creation/approval, PO preparation, procurement tracking, reporting exports, and read-only TQM access.
4. **Storekeeper (`STOREKEEPER`)**: Physical GRN confirmation, material issue/return execution, adjustment requests, transfer dispatch and destination receipt, view-only reports (`REPORTS_VIEW` without export), and read-only TQM access.
5. **Academic Evaluator**: Audits multi-user workflows, Q13 live telemetry and isolated benchmarks, ledger invariants, security boundaries, and empirical TQM outputs during live demonstrations.

Full stakeholder mapping resides in [STAKEHOLDER_ANALYSIS.md](STAKEHOLDER_ANALYSIS.md).

---

## 3. Functional Requirements

- **FR-01 — Authentication & Session Security (`REQ-AUTH-01`, `REQ-AUTH-02`)**: Auth.js v5 Credentials login backed by PostgreSQL `User` records (`bcryptjs` hashes), sliding-window login rate limiting, `tokenVersion` + `isActive` validation on every protected server request (`requireAuth()`), dynamic host-preserving redirects (`trustHost: true`), and `AUTH_DENIED` audit logging.
- **FR-02 — Dashboard & Live Analytics (`REQ-DASH-01`)**: Active SKU count, separate On-Hand and In-Transit Global WAC valuations, low-stock and open PO counts, Recharts 30-day Inbound/Outbound movement trends, category valuations, real 30-day turnover (`ISSUE_OUT / onHand`), fast/slow-moving SKUs, recent ledger movements, and global quick search.
- **FR-03 — Product & Supplier Master (`REQ-PROD-01`, `REQ-SUP-01`)**: Unique SKU/barcode enforcement, deactivation instead of hard deletion (`INACTIVE` products/suppliers blocked in new issues/POs), prohibited direct stock editing post-creation, optional single-warehouse `OPENING_STOCK` on create, and GRN defect-rate supplier metrics.
- **FR-04 — Procurement & GRN (`REQ-PUR-01`, `REQ-GRN-01`)**: Two-step PR -> PO workflow (`ADMIN` approves POs), duplicate-GRN blocking (`idempotencyKey`), partial receipts, immediate `acceptedQty` posting + Global WAC update (`Product` row lock), and `DISCREPANCY_PENDING` verification (`approved excess` or `returned/written off` + `DefectLog`).
- **FR-05 — Inventory Operations & Ledger (`REQ-INV-01..03`)**: Threshold-governed Material Issues, issue-bounded Material Returns, two-tier threshold Adjustments (`> 25` units or `> ₹10,000` requires `ADMIN`), immutable `StockMovement` append-only ledger, and full balance reconciliation.
- **FR-06 — Warehouses & Four-Stage Transfers (`REQ-WH-01`)**: Multi-warehouse balances, bin locations, `REQUESTED -> APPROVED -> DISPATCHED -> RECEIVED / RECEIVED_WITH_DISCREPANCY`, explicit `TRANSIT_LOSS` recording (`quantityDelta = 0` audit entry + `DefectLog`), and source/destination reconciliation.
- **FR-07 — Q13 Search & Isolated Benchmarks (`REQ-Q13-01..04`, `REQ-PERF-01`)**: Multi-filter CTE product search, deterministic `ASC`/`DESC` DB sorting, `Ctrl+K` / `Cmd+K` Global Quick Search, `BTREE` + `pg_trgm` GIN optimization, `EXPLAIN (ANALYZE, BUFFERS)` telemetry, and isolated `1K` / `10K` / `25K` indexed vs. unindexed cold/warm benchmarking.
- **FR-08 — Saved Search Presets (`REQ-Q13-05` — `PROPOSED`)**: User-scoped filter/sort JSON persistence explicitly marked **`PROPOSED` — awaiting instructor confirmation** (`DEC-11`).
- **FR-09 — Reporting & Formula-Safe Exports (`REQ-RPT-01`)**: Six parameterized live reports (`stock`, `valuation`, `movements`, `low_stock`, `purchases`, `user_activity`), CSV (UTF-8 BOM), `.xlsx` (`exceljs`), and `.pdf` (`jspdf-autotable`) downloads sanitized against spreadsheet formula injection (`DEC-21`: `STOREKEEPER` blocked with HTTP `403`).
- **FR-10 — In-App TQM Hub (`REQ-TQM-01`)**: House of Quality, live FMEA + `1–10` validated RPN calculator, live `DefectLog` checksheet, Recharts Pareto (80/20), 4M Fishbone, PDCA cycle tracker, and real-time KPI strip without synthetic defect/PDCA seeding (`DEC-22`).

---

## 4. Role-Based Access Control (RBAC) Matrix

| Capability (`Permission`) | `ADMIN` | `INVENTORY_MANAGER` | `PURCHASE_MANAGER` | `STOREKEEPER` |
| :--- | :---: | :---: | :---: | :---: |
| Admin Users, Thresholds & Audit Logs | Yes | No | No | No |
| Product Catalog Write & Opening Stock | Yes | Yes | No | No |
| Supplier Write | Yes | No | Yes | No |
| PR Create / PR Approve | Yes / Yes | Yes / No | Yes / Yes | Yes / No |
| PO Prepare (`PO_CREATE`) / PO Approve (`PO_APPROVE`) | Yes / Yes | No / No | Yes / No | No / No |
| GRN Receive (`GRN_RECEIVE`) / Discrepancy Verify | Yes / Yes | No / Yes | No / No | Yes / No |
| Issues & Returns (`ISSUE_CREATE`, `RETURN_CREATE`) | Yes | Yes | No | Yes |
| Large Issue & Normal Adjustment Approval | Yes | Yes | No | No |
| High-Impact Adjustment Approval (`> threshold`) | Yes | No | No | No |
| Transfer Request / Approve / Dispatch & Receive | Yes / Yes / Yes | Yes / Yes / No | No / No / No | Yes / No / Yes |
| Ledger Reconciliation (`RECONCILE_RUN`) | Yes | Yes | No | No |
| Q13 Search & Benchmark Execution | Yes | Yes | Yes | Yes |
| Reports View / Export (`CSV`, `XLSX`, `PDF`) | Yes / Yes | Yes / Yes | Yes / Yes | Yes / **No (`403`)** |
| TQM Hub View / Write (`FMEA`, `DefectLog`, `PDCA`) | Yes / Yes | Yes / Yes | Yes / No | Yes / No |

> **Universal Segregation-of-Duties Invariant (`DEC-16`)**: `assertNotSelfApproval()` rejects self-approval (`requesterId === approverId`) across **every** approval workflow regardless of role (`ADMIN` included).

---

## 5. System Interfaces, Data Integrity & Concurrency Rules

- **API Interfaces**: Authenticated REST JSON/binary Next.js Route Handlers under `/api/*` returning structured `{ error, details? }` with Zod schema validation (`400`), `AuthError` (`401`), `ForbiddenError` (`403`), `Conflict` (`409`), and sliding-window rate limits (`429`).
- **Concurrency & Atomicity**: Every stock balance mutation executes inside `prisma.$transaction`, sorts `(warehouseId, productId)` pairs deterministically, executes `INSERT ... ON CONFLICT DO NOTHING` for missing rows, acquires row locks via parameterized `SELECT ... FOR UPDATE`, enforces PostgreSQL `CHECK ("quantityOnHand" >= 0)`, and records the `StockBalance` update and `StockMovement` row atomically.
- **Idempotency**: `@unique idempotencyKey` fields on `PurchaseRequest`, `PurchaseOrder`, `GoodsReceipt`, `MaterialIssue`, `MaterialReturn`, `StockAdjustment`, `StockTransfer`, and transfer dispatch/receipt steps prevent duplicate movements on retries.

---

## 6. Q13 Performance & Measurement Requirements

- **Independent Timing Separation**: `EXPLAIN (ANALYZE, BUFFERS)` engine execution (`executionTimeMs`), Node query execution (`dbMs`), server handler duration (`apiMs`), and browser `fetch()` duration (`clientMs`) are captured via `performance.now()` and reported independently without cross-labeling.
- **Isolation Guarantee (`DEC-12`, `DEC-20`)**: All sequential vs. indexed scaling comparisons run solely on isolated `benchmark_catalog_1k`, `benchmark_catalog_10k`, and `benchmark_catalog_25k` tables, preserving operational table speed and integrity.

---

## 7. Verification Criteria & Constraints

Every requirement is verified against automated unit + live Neon PostgreSQL integration suites (`tests/milestone2-*` through `tests/milestone7-*` documented in [TEST_PLAN.md](TEST_PLAN.md)) plus multi-port desktop (`1280×800`) and mobile (`390×844`) browser verification.
