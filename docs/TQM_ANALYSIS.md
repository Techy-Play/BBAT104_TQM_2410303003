# Total Quality Management (TQM) Analysis — StockFlow

**Course**: BBAT104 – Fundamentals of Total Quality Management  
**University**: Amrapali University  
**Student Roll Number**: `2410303003`  
**Assigned Quality Goal**: **Q13 – Faster Search & Retrieval**  
**In-App Hub Route**: `/tqm` ([tqm-workspace.tsx](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/components/tqm-workspace.tsx), [src/server/tqm.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/tqm.ts))

---

## 1. Stakeholder Requirements & Voice of Customer (VOC → CTQ)

| VOC ID | Stakeholder | Voice of Customer (VOC) | Priority (1–5) | Critical to Quality (CTQ) Metric | Target Specification | Verification Mechanism |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| **VOC-01** | Warehouse / Inventory Ops | Never oversell stock or lose balance accuracy during concurrent requests | 5 | Ledger Discrepancy Count (`SUM(delta) - balance`) | `0` discrepancies | `runStockReconciliation()` + `TEST-M3-02` / `TEST-M3-07` |
| **VOC-02** | Storekeeper / Managers | Locate SKUs, suppliers, and POs rapidly even as catalog reaches 10K–25K rows | 5 | Q13 Indexed Query Execution Time (`executionTimeMs`) | Index Scan / `pg_trgm` GIN speedup over `Seq Scan` | Isolated 1K/10K/25K Benchmark Lab (`/benchmarks`, `TEST-M5-05`) |
| **VOC-03** | Audit & Management | Prevent self-approval and unauthorized bulk adjustments/exports | 5 | Self-Approval Violations & Unauthorized Export Leaks | `0` violations (`HTTP 403` + `AUTH_DENIED`) | `assertNotSelfApproval()` + `requireAuth()` (`TEST-M3-09`, `TEST-M6-02`) |
| **VOC-04** | Purchase & Receiving | Catch duplicate GRNs and segregate damaged/rejected/excess deliveries | 4 | Duplicate GRN Rate & Discrepancy Capture | `0` duplicates; 100% defect capture | GRN idempotency key + `DISCREPANCY_PENDING` (`TEST-M4-02`, `TEST-M4-03`) |
| **VOC-05** | Multi-Warehouse Ops | Track stock in transit between warehouses and account for transit losses | 4 | Source/Destination Reconciliation + In-Transit Valuation | 100% balance match | 4-stage transfer lifecycle + `TRANSIT_LOSS` (`TEST-M4-04`) |

---

## 2. House of Quality (HOQ) & Engineering Poka-Yoke Controls

Every VOC need maps directly to an automated error-proofing (**Poka-Yoke**) safeguard enforced at the database, API, and UI levels:

1. **Row-Locked Ledger (`ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` + PostgreSQL `CHECK (quantityOnHand >= 0)`)**: Eliminates negative stock even under simultaneous overlapping requests ([stock-engine.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/stock-engine.ts)).
2. **Idempotency Locks (`@unique idempotencyKey`) + `LoadingButton` UI Disable**: Prevents double-click or retry duplication on GRNs, issues, adjustments, and transfers.
3. **Universal Dual-Control (`assertNotSelfApproval()`)**: Blocks any user (`ADMIN` included) from approving their own PR, PO, stock adjustment, transfer, or GRN discrepancy.
4. **PostgreSQL `BTREE` + `pg_trgm` GIN Optimization**: Eliminates sequential full-table scans on selective lookups across 10K–25K records ([PERFORMANCE_BENCHMARKS.md](file:///c:/Users/Lokesh/Desktop/TQM/Project/docs/PERFORMANCE_BENCHMARKS.md)).
5. **OWASP Export Sanitization (`sanitizeSpreadsheetCell`) & RBAC Export Gate (`DEC-21`)**: Prefixes spreadsheet formula payloads (`=`, `+`, `-`, `@`, `\t`, `\r`) and restricts bulk CSV/XLSX/PDF exports from `STOREKEEPER` view-only accounts.

---

## 3. SIPOC Process Architecture (Core Procurement-to-Issue Flow)

- **Suppliers**: External Vendors (`Supplier`), Internal Department Requesters (`STOREKEEPER`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`).
- **Inputs**: Purchase Requests (`PR`), Approved Purchase Orders (`PO`), Physical Shipments, Barcode/SKU Catalog Filters, Inter-Warehouse Transfer Requests.
- **Process**:
  1. PR Approval → PO Preparation → Admin PO Approval (`assertNotSelfApproval`)
  2. Physical GRN Confirmation (`acceptedQty` → Global WAC & `StockBalance`; `damaged`/`rejected`/`excess` → `DISCREPANCY_PENDING` verification)
  3. Inter-Warehouse Dispatch (`TRANSFER_OUT`) → In-Transit Monitoring → Destination Receipt (`TRANSFER_IN` + `TRANSIT_LOSS`)
  4. Threshold-Governed Issues, Issue-Linked Returns, Two-Tier Adjustments, Q13 Indexed Search & Reporting Exports
- **Outputs**: Immutable `StockMovement` Ledger, Reconciled `StockBalance`, Global WAC Valuation, `DefectLog` Checksheets, Filtered CSV/XLSX/PDF Reports, `EXPLAIN ANALYZE` Benchmarks.
- **Customers**: Storekeepers, Inventory Managers, Purchase Managers, Administrators, Academic Evaluators.

---

## 4. Failure Mode and Effects Analysis (FMEA) & RPN Scoring

Seeded and managed live in PostgreSQL table `FmeaItem` (`RPN = Severity × Occurrence × Detection`, integer inputs validated strictly `1..10`):

| Process Step | Failure Mode | S | O | D | RPN | Poka-Yoke Safeguard |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Material Issue / Stock Out** | Concurrent requests oversell available stock into negative balance | 9 | 4 | 5 | **180** | `ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` inside `$transaction` + DB `CHECK >= 0` |
| **Goods Receiving (GRN)** | Duplicate GRN submission double-credits warehouse stock | 8 | 5 | 4 | **160** | Unique `idempotencyKey` constraint + remaining PO `orderedQty` validation |
| **Catalog Search & Retrieval (Q13)** | Unindexed wildcard queries degrade search response time on large catalogs | 7 | 6 | 3 | **126** | `BTREE` + PostgreSQL `pg_trgm` GIN indexes, selective projections, CTE pagination |
| **Approval & RBAC Governance** | Requester approves own PO, Large Issue, or Stock Adjustment | 9 | 3 | 4 | **108** | Universal `assertNotSelfApproval()` + server-side `requireAuth()` RBAC |

*(Authorized `ADMIN` and `INVENTORY_MANAGER` users can recalculate FMEA scores live in `/tqm` via `PATCH /api/tqm/fmea/[id]`, automatically recomputing `RPN` and recording an `AuditLog` entry.)*

---

## 5. Defect Checksheet, Pareto (80/20), Fishbone (4M) & PDCA Policy (`DEC-22`)

- **Zero Fabricated Defect/PDCA Data (`DEC-22`)**: StockFlow never auto-seeds synthetic `DefectLog` or `PdcaAction` rows.
  - **`DefectLog` Sources**: Populated automatically by real operational discrepancies (GRN damaged/rejected verification and warehouse transfer `TRANSIT_LOSS`) or authorized manual quality submissions in `/tqm`.
  - **Pareto & 4M Ishikawa Fishbone**: `buildParetoFromDefects()` and `buildFishboneFromDefects()` ([src/server/tqm.ts](file:///c:/Users/Lokesh/Desktop/TQM/Project/src/server/tqm.ts)) compute live counts, cumulative percentages (`<= 80%` vital-few threshold), and 4M root-cause branches (`PEOPLE`, `PROCESS`, `SOFTWARE_CODE`, `INFRASTRUCTURE`). When zero defects exist, `/tqm` displays clean empty states.
  - **Measured Q13 Empirical Improvement (Observed Baseline from Neon Benchmarks)**:
    - **25,000-Row Exact SKU Lookup (`SKU_EXACT`)**: Improved from `1.881 ms` (`674` buffer pages, `Seq Scan`) to **`0.045 ms`** (`3` buffer pages, B-tree `Index Scan`) — **41.80x engine speedup**.
    - **25,000-Row Name Substring (`NAME_SUBSTRING`, `"Series-249"`)**: Improved from `5.030 ms` (`338` pages, `Seq Scan`) to **`0.641 ms`** (`109` pages, `pg_trgm` GIN `Bitmap Index Scan`) — **7.85x engine speedup** and eliminated warm Node-to-Neon tail latency spikes (`2,006.66 ms` -> `401.60 ms` max).


---

## Governance & Continuous Feedback Updates (M15)

- **Platform-Owner Exclusive TQM Hub**: The **TQM & Quality Assurance Hub (`BBAT104 — Q13`)** at `/tqm` is visible and accessible exclusively to `SUPER_ADMIN` (Platform Owner), ensuring Store Admins and operational staff cannot alter or view cross-store quality governance while real GRN/transfer defects continue to flow into `DefectLog` automatically.
- **Role-Hierarchy Complaints Loop**: User-reported UI/UX, functional, product quality, procurement, and internal operational issues submitted on `/complaints` are routed automatically to the responsible manager, Store Admin, or Platform Super Admin and tracked with audit logs and notifications to inform PDCA corrective actions.
