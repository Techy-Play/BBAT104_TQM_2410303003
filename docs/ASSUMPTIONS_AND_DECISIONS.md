# Assumptions and Decisions Log — StockFlow

**Project**: StockFlow – Intelligent Inventory & Operations Management System  
**Roll Number**: `2410303003` | **Quality Goal**: `Q13 – Faster Search & Retrieval`  
**Last Updated**: 2026-12-10

---

## Status Definitions
- **APPROVED**: Confirmed by project owner; binding for architecture, database, and implementation.
- **PROPOSED**: Sensible engineering/business default proposed for confirmation before major implementation.
- **REJECTED**: Explicitly ruled out to prevent scope creep or policy violations.

---

## 1. Repository, Stack, Auth & Database Decisions

| ID | Topic | Decision / Assumption | Status | Rationale & System Impact |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-01** | Repository Topology | Initialize Git directly inside `TQM/Project/` (no nested repos), connected via SSH to `git@github.com:Techy-Play/BBAT104_TQM_2410303003.git` with `main` and `develop` branches. | `APPROVED` | Matches GitHub workflow requirements and keeps course reference documents outside the app source tree. |
| **DEC-02** | Database Provider | Use **Neon PostgreSQL** (pooled `DATABASE_URL` + `DIRECT_URL` for migrations), with Node.js LTS locally and Vercel for deployment. `.env` is strictly local/ignored; `.env.example` committed with placeholders only. | `APPROVED` | Supports Prisma migrations, serverless Next.js on Vercel, and PostgreSQL `pg_trgm` / `BTREE` indexing for Q13. |
| **DEC-03** | Authentication & Session Safeguards | Use **Auth.js (NextAuth)** Credentials provider with PostgreSQL-backed `User`/`Role` records, `bcryptjs` password hashing, JWT sessions, and server-side RBAC + `tokenVersion`/`isActive` revocation check. Four demo accounts with clearly labeled dummy credentials displayed on the login page for academic viva/demo convenience. | `APPROVED` | Preserves stateless JWT scalability on Vercel while guaranteeing immediate session revocation on deactivation/role change/password reset. |

---

## 2. Role Permissions, Approvals & Workflow Decisions

| ID | Topic | Decision / Assumption | Status | Rationale & System Impact |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-04** | Purchase Request & Purchase Order Authority | `STOREKEEPER`, `INVENTORY_MANAGER`, and `PURCHASE_MANAGER` can create PRs. `PURCHASE_MANAGER` or `ADMIN` can approve PRs. `PURCHASE_MANAGER` prepares POs. `ADMIN` approves POs before supplier issuance. Users cannot approve their own requests (`createdById !== approvedById`). | `APPROVED` | Enforces segregation of duties between requesting, ordering, and financial commitment. |
| **DEC-05** | Goods Receiving (GRN) & Discrepancies | `PURCHASE_MANAGER` creates/tracks POs; `STOREKEEPER` records physical GRNs supporting partial deliveries. Accepted quantities update inventory on GRN confirmation; damaged, rejected, and excess quantities require discrepancy verification by `INVENTORY_MANAGER` or `ADMIN`. Undelivered quantities stay pending on PO. | `APPROVED` | Separates ordering from physical receiving while protecting stock accuracy from unverified discrepancies. |
| **DEC-06** | Stock Adjustment Approvals | `STOREKEEPER` submits adjustment, damage, and loss requests. `INVENTORY_MANAGER` approves normal adjustments. `ADMIN` approval is mandatory when configurable quantity or monetary thresholds are exceeded. Stock updates only upon approval. | `APPROVED` | Prevents unauthorized stock write-offs and preserves auditability. |
| **DEC-07** | Inter-Warehouse Transfers | `INVENTORY_MANAGER` or `STOREKEEPER` creates transfer requests; `INVENTORY_MANAGER` or `ADMIN` approves; source `STOREKEEPER` dispatches (moving stock to `IN_TRANSIT`); destination `STOREKEEPER` confirms receipt; destination stock updates on confirmation; discrepancies/transit losses are explicitly recorded. | `APPROVED` | Accounts for physical transit time and prevents double-counting or silent disappearance of stock in transit. |

---

## 3. Stock Valuation, Initialization & Returns Decisions

| ID | Topic | Decision / Assumption | Status | Rationale & System Impact |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-08** | Stock Valuation Method | Use **Weighted Average Cost (WAC)**, recalculated upon confirmed GRN receipts, falling back to the Product Master `costPrice` as opening cost. | `APPROVED` | Avoids FIFO layer-fragmentation complexity while maintaining accurate cost valuation. |
| **DEC-09** | Opening Stock Initialization | New products default to `0` stock. Authorized users may optionally supply opening quantity and warehouse during product creation, generating an immutable `OPENING_STOCK` movement. Ordinary product edits can never alter stock quantity. | `APPROVED` | Guarantees 100% of stock balance is explainable by the immutable `StockMovement` ledger. |
| **DEC-10** | Material Returns & Batch Metadata | Every `MaterialReturn` must link to an existing `MaterialIssue` with strict check `sum(returned) <= issuedQty`. Include optional `batchNumber` and `expiryDate` on `GoodsReceiptItem` and `StockMovement`, without full batch-split `StockBalance` tracking in v1. | `APPROVED` | Prevents fabricated stock inflation via unreferenced returns while keeping v1 schema lean. |

---

## 4. Q13, Benchmarking & TQM Decisions

| ID | Topic | Decision / Assumption | Status | Rationale & System Impact |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-11** | Q13 5th Feature Discrepancy | Official Q13 guidelines list 4 features while requiring 5. Document this discrepancy clearly and implement **Saved Search Presets** as a `PROPOSED` fifth feature awaiting instructor confirmation. | `APPROVED` | Maintains academic honesty while delivering cohesive search UX without inventing unapproved requirements. |
| **DEC-12** | Isolated Q13 Benchmarking Environment | Seed reproducible `1,000`, `10,000`, and `25,000` product datasets in isolated benchmark tables (separate from live operational inventory) to compare indexed (`BTREE` + `pg_trgm`) vs non-indexed retrieval across cold and warm runs, recording real `DB Query Time`, `API Response Time`, and `Client Elapsed Time` (`min`, `avg`, `median`, `max`). | `APPROVED` | Ensures live business tables never suffer unindexed scans or synthetic data pollution while providing scientifically valid benchmarks. |
| **DEC-13** | Phased TQM Hub & Exports | Implement an in-app TQM & Quality Hub (HOQ, FMEA + RPN, Defect Checksheet, Pareto, Fishbone, PDCA, KPI Monitoring) connected to real DB records/tests, plus CSV, XLSX, and PDF report exports. | `APPROVED` | Satisfies General Review mandate that TQM tools tie directly to live software controls and empirical data. |

---

## 5. Approved Technical & Workflow Decisions (OQ-01 through OQ-07)

| ID | Topic | Approved Rule / Decision | Status | Rationale & System Impact |
| :--- | :--- | :--- | :--- | :--- |
| **DEC-14 (OQ-01)** | Global vs. Per-Warehouse WAC | Maintain **Global Weighted Average Cost (WAC) per Product** (`Product.weightedAvgCost` updated across all company stock on confirmed GRN receipts; `Product.costPrice` serves as opening fallback). | `APPROVED` | Keeps inter-warehouse transfers cost-neutral and total inventory valuation unambiguous across warehouses. |
| **DEC-15 (OQ-02)** | Split GRN Posting & Excess Handling | Post `acceptedQty` (within remaining `orderedQty - receivedAcceptedQty`) to `StockBalance` immediately upon `STOREKEEPER` GRN confirmation. Hold `damagedQty`, `rejectedQty`, and `excessQty` in `DISCREPANCY_PENDING` for verification by `INVENTORY_MANAGER` or `ADMIN`. Verifier can approve excess into stock (updating `StockBalance`, WAC, and `StockMovement(GRN_IN)`) or mark excess/damaged/rejected as returned to supplier (and log defect). | `APPROVED` | Avoids blocking healthy accepted stock while ensuring strict supervisory verification over discrepancies and supplier quality tracking. |
| **DEC-16 (OQ-03)** | Universal No-Self-Approval Rule | Enforce `requesterId !== approverId` across **all** approval workflows (PRs, POs, stock adjustments, stock transfers, and GRN discrepancy verification) regardless of the requester's role (including `ADMIN`). | `APPROVED` | Guarantees dual-control and audit integrity across all 4 demo accounts. |
| **DEC-17 (OQ-04)** | In-Transit Valuation & Transit Loss Accounting | Maintain separate **On-Hand Valuation** and **In-Transit Valuation**. Deduct source stock on transfer dispatch (`TRANSFER_OUT`), add received qty on destination confirmation (`TRANSFER_IN`), and record transit losses explicitly in `StockTransferItem.transitLossQty`, an audit `StockMovement(TRANSIT_LOSS, quantityDelta = 0)` entry, and `DefectLog`. | `APPROVED` | Preserves the exact ledger reconciliation invariant (`SUM(quantityDelta) == StockBalance.quantityOnHand`) while ensuring full traceability of transit losses. |
| **DEC-18 (OQ-05)** | Default Currency & Adjustment Thresholds | Seed `SystemSetting` with currency `INR (₹)`, `adjustmentQtyThreshold = 25` units, and `adjustmentValueThreshold = 10000.00` (₹10,000). `ADMIN` can configure these settings in-app. | `APPROVED` | Aligns with evaluation context and avoids hardcoded approval thresholds. |
| **DEC-19 (OQ-06)** | Opening Stock at Product Creation | Support a single optional opening-stock `warehouseId` and `openingQty` during initial product creation (defaulting to `0` if omitted), generating an immutable `OPENING_STOCK` movement. Direct editing of stock quantity on the product edit form is permanently prohibited. | `APPROVED` | Keeps initial product creation streamlined while enforcing 100% ledger traceability. |
| **DEC-20 (OQ-07)** | Three Scale-Isolated Benchmark Tables | Create three isolated benchmark tables (`BenchmarkCatalog1k`, `BenchmarkCatalog10k`, `BenchmarkCatalog25k`) containing `1,000`, `10,000`, and `25,000` equivalent seeded product records, with paired indexed (`BTREE` + `pg_trgm` GIN) and unindexed columns on the same physical dataset scale. | `APPROVED` | Guarantees unindexed sequential scans strictly scan `1,000`, `10,000`, or `25,000` rows without touching live operational inventory. |
| **DEC-21 (M6-D1)** | Storekeeper Report Export Permissions | Keep `STOREKEEPER` as `REPORTS_VIEW` only (no CSV/XLSX/PDF export). `ADMIN`, `INVENTORY_MANAGER`, and `PURCHASE_MANAGER` retain both `REPORTS_VIEW` and `REPORTS_EXPORT`. Enforced server-side on every export endpoint. | `APPROVED` | Preserves least-privilege bulk data export governance while maintaining operational visibility for Storekeepers. |
| **DEC-22 (M6-D2)** | Live TQM Defect & PDCA Data Policy | Never automatically seed fabricated `DefectLog` or `PdcaAction` rows. `DefectLog` must populate strictly from real operational discrepancies (GRN damage/rejection, transfer transit losses) or authorized manual submissions; `PdcaAction` records genuine improvements and empty states render when none exist. | `APPROVED` | Guarantees Pareto charts, Fishbone diagrams, PDCA logs, and KPI monitors reflect genuine system evidence (`Prompt §10`). |

---

## 6. Pending External Clarifications

| ID | Topic | Status | Notes |
| :--- | :--- | :--- | :--- |
| **EXT-01** | Q13 5th Feature Instructor Confirmation | `PROPOSED` | Official Q13 table lists 4 features while guidelines require 5. **Saved Search Presets** is documented and marked `PROPOSED` pending teacher confirmation (`DEC-11`). |

---

## 7. Rejected Approaches (Explicitly Excluded)

| ID | Approach | Status | Reason for Rejection |
| :--- | :--- | :--- | :--- |
| **REJ-01** | Direct `quantity` editing on Product Edit form | `REJECTED` | Violates Decision #9 & Rule 5 (breaks ledger auditability). |
| **REJ-02** | Running unindexed `Seq Scan` benchmarks on live operational `Product` table | `REJECTED` | Violates Decision #12 (risks degrading live queries and polluting operational data). |
| **REJ-03** | Client-only RBAC hiding buttons without server-side role checks | `REJECTED` | Violates security rules; all API routes and Server Actions must enforce RBAC server-side. |
| **REJ-04** | Hardcoded / fabricated benchmark timings or decorative TQM charts | `REJECTED` | Violates Prompt §7, §10, and General Review rules. |
