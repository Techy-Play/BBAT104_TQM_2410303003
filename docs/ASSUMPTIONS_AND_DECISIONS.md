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

## 5. Proposed Technical Assumptions & Open Questions (Awaiting Confirmation)

| ID | Topic | Proposed Rule / Assumption | Status | Why Decision Matters |
| :--- | :--- | :--- | :--- | :--- |
| **PROP-01 (OQ-01)** | Global vs. Per-Warehouse WAC | Maintain **Global WAC per Product** (`Product.weightedAvgCost` updated on GRN across total company stock) rather than per-warehouse WAC. | `PROPOSED` | If WAC were per-warehouse, inter-warehouse transfers between warehouses with different historical receipts would alter destination valuation or require transfer-cost rules. Global WAC keeps valuation uniform and transfers cost-neutral. |
| **PROP-02 (OQ-02)** | Split GRN Posting on Partial Discrepancy | When a GRN line has both `acceptedQty > 0` and `damagedQty/rejectedQty/excessQty > 0`, post `acceptedQty` (capped at `ordered - previouslyAccepted`) to `StockBalance` immediately upon `STOREKEEPER` confirmation, and hold only the discrepancy (`damaged`/`rejected`/`excess`) in `DISCREPANCY_PENDING` for `INVENTORY_MANAGER`/`ADMIN` resolution. Excess accepted by verifier increments stock & updates PO; rejected/damaged moves to supplier return / write-off log. | `PROPOSED` | Avoids blocking healthy accepted stock in receiving bays while awaiting manager sign-off on a couple of damaged boxes. |
| **PROP-03 (OQ-03)** | Universal No-Self-Approval Rule | Enforce `requesterId !== approverId` across **all** approval workflows (PR, PO, Stock Adjustment, Stock Transfer, GRN Discrepancy) and **all** roles including `ADMIN` (during 4-user demo, another role/user approves). | `PROPOSED` | Prevents an `ADMIN` account from bypassing dual-control during live TQM/audit verification. |
| **PROP-04 (OQ-04)** | In-Transit Valuation & Transit Loss Accounting | Track `IN_TRANSIT` stock separately from `ON_HAND` warehouse stock using `StockTransferItem` (`dispatchedQty - receivedQty - transitLossQty`). At dispatch, deduct source (`TRANSFER_OUT`); at receipt, add accepted qty to destination (`TRANSFER_IN`) and record shortfall as `TRANSIT_LOSS` on the transfer item + audit ledger. Dashboard shows both `On-Hand Valuation` and `In-Transit Valuation`. | `PROPOSED` | Ensures conservation of units (`Source Out == Dest In + In-Transit + Transit Loss`) with zero phantom inventory. |
| **PROP-05 (OQ-05)** | Adjustment Threshold Defaults & Currency | Store `adjustmentQtyThreshold` (default `25` units), `adjustmentValueThreshold` (default `10000`), and `currencyCode` (default `INR`, `₹`) in a `SystemSetting` table configurable by `ADMIN`. | `PROPOSED` | Matches Amrapali University (India) evaluation context and avoids hardcoding approval limits in code. |
| **PROP-06 (OQ-06)** | Opening Stock Warehouse Scope | Allow specifying opening stock for **one initial warehouse** (or multiple `{ warehouseId, quantity }` rows) at product creation, with at least 3 default warehouses seeded (`WH-MAIN`, `WH-NORTH`, `WH-DISP`). | `PROPOSED` | Clarifies Product Create UI/Zod schema before building the form and server action. |
| **PROP-07 (OQ-07)** | Benchmark Scale Storage Strategy | Use two dedicated isolated tables (`BenchmarkCatalogIndexed` and `BenchmarkCatalogUnindexed`) populated with `25,000` deterministic rows tagged by a `scaleBucket` (`1000` / `10000` / `25000` — or 3 isolated tables/views? Wait: filtering by `scaleBucket` on an unindexed table still scans 25k rows! So using **3 isolated table pairs** or separate scale-bounded tables `BenchmarkItem_1k`, `BenchmarkItem_10k`, `BenchmarkItem_25k` — or `BenchmarkItem` partitioned/separate — ensures a `1,000`-row unindexed sequential scan truly scans only `1,000` rows, not `25,000`!). | `PROPOSED` | Crucial for scientific validity: if a `1,000`-row test merely added `WHERE scale = 1000` on a 25k-row unindexed table, PostgreSQL would still seq-scan all 25,000 rows, invalidating 1k vs 10k vs 25k comparisons! Three scale-isolated pairs (or materialized scale tables) guarantee exact row-count scans. |

---

## 6. Rejected Approaches (Explicitly Excluded)

| ID | Approach | Status | Reason for Rejection |
| :--- | :--- | :--- | :--- |
| **REJ-01** | Direct `quantity` editing on Product Edit form | `REJECTED` | Violates Decision #9 & Rule 5 (breaks ledger auditability). |
| **REJ-02** | Running unindexed `Seq Scan` benchmarks on live operational `Product` table | `REJECTED` | Violates Decision #12 (risks degrading live queries and polluting operational data). |
| **REJ-03** | Client-only RBAC hiding buttons without server-side role checks | `REJECTED` | Violates security rules; all API routes and Server Actions must enforce RBAC server-side. |
| **REJ-04** | Hardcoded / fabricated benchmark timings or decorative TQM charts | `REJECTED` | Violates Prompt §7, §10, and General Review rules. |
