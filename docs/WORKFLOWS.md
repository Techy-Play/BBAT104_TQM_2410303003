# Business Workflows & Role Matrix — StockFlow

**Project**: StockFlow – Intelligent Inventory & Operations Management System  
**Last Updated**: 2026-12-10

---

## 1. Role-Based Access Control (RBAC) Matrix

| Capability / Action | `ADMIN` | `INVENTORY_MANAGER` | `PURCHASE_MANAGER` | `STOREKEEPER` |
| :--- | :---: | :---: | :---: | :---: |
| User Management, Roles, Threshold Settings, Audit Logs | ✅ | ❌ | ❌ | ❌ |
| Create / Edit Products (Master Data, no direct stock edit) | ✅ | ✅ | ❌ (View) | ❌ (View) |
| Manage Suppliers | ✅ | ❌ (View) | ✅ | ❌ (View) |
| Create Purchase Request (PR) | ✅ | ✅ | ✅ | ✅ |
| Approve Purchase Request (not own request) | ✅ | ❌ | ✅ | ❌ |
| Prepare Purchase Order (PO) | ✅ | ❌ (View) | ✅ | ❌ (View) |
| Approve Purchase Order (not own PO) | ✅ | ❌ | ❌ | ❌ |
| Record Physical Goods Receipt (GRN) | ✅ | ❌ (View) | ❌ (View) | ✅ |
| Verify GRN Discrepancy (Damaged / Rejected / Excess, not own GRN) | ✅ | ✅ | ❌ | ❌ |
| Material Issue (normal) & Material Return | ✅ | ✅ | ❌ | ✅ |
| Approve Large Material Issue (above threshold, not own issue) | ✅ | ✅ | ❌ | ❌ |
| Submit Stock Adjustment / Damage / Loss Request | ✅ | ✅ | ❌ | ✅ |
| Approve Normal Stock Adjustment (below threshold, not own) | ✅ | ✅ | ❌ | ❌ |
| Approve High-Value/Qty Adjustment (above threshold, not own) | ✅ | ❌ | ❌ | ❌ |
| Request Warehouse Transfer | ✅ | ✅ | ❌ | ✅ |
| Approve Warehouse Transfer (not own request) | ✅ | ✅ | ❌ | ❌ |
| Dispatch / Receive Warehouse Transfer | ✅ | ❌ (View) | ❌ | ✅ |
| Stock Reconciliation Run | ✅ | ✅ | ❌ (View) | ❌ (View) |
| Q13 Search, Quick Search & Benchmarking | ✅ | ✅ | ✅ | ✅ |
| Operational Reports & CSV/XLSX/PDF Exports | ✅ | ✅ | ✅ (Purchase/Stock) | ✅ (Limited) |
| TQM & Quality Hub (FMEA, Defects, PDCA, KPI) | ✅ | ✅ | ✅ (Read/Defect) | ✅ (Read/Defect) |

---

## 2. Workflow 1: Product Creation & Opening Stock Initialization

1. **Trigger**: `ADMIN` or `INVENTORY_MANAGER` submits New Product form.
2. **Poka-Yoke Validations**:
   - Unique `SKU` and unique optional `barcode` verified pre-insert and via DB unique constraints.
   - `sellingPrice >= 0`, `costPrice >= 0`, `minStockLevel >= 0`.
   - Optional opening stock accepts a **single optional warehouse** (`warehouseId`) and `openingQty > 0` during initial product creation.
3. **Atomic DB Transaction**:
   - Insert `Product` (`weightedAvgCost = costPrice`).
   - If `openingQty > 0`, upsert `StockBalance(productId, warehouseId)` with `quantityOnHand = openingQty`, and insert immutable `StockMovement(type = OPENING_STOCK, quantityDelta = +openingQty, previousStock = 0, resultingStock = openingQty, unitCost = costPrice)`.
   - Write `AuditLog(CREATE)`.
4. **Edit Lock**: Product Edit endpoint explicitly rejects/strips any stock quantity field; stock changes only via transactional workflows below.

---

## 3. Workflow 2: Procure-to-Stock (`PR → PO → GRN → Stock`)

```mermaid
flowchart LR
    PR_C["PR Created\n(SK / IM / PM)"] --> PR_A["PR Approved\n(PM / ADMIN, not creator)"]
    PR_A --> PO_C["PO Prepared\n(PM / ADMIN)"]
    PO_C --> PO_A["PO Approved\n(ADMIN, not creator)"]
    PO_A --> GRN["GRN Physical Receipt\n(STOREKEEPER)"]
    GRN --> ACC["Accepted Qty ->\nStockBalance + WAC + GRN_IN"]
    GRN --> DISC{"Damaged / Rejected /\nExcess > 0?"}
    DISC -- "Yes" --> VER["Discrepancy Verification\n(IM / ADMIN)"]
    DISC -- "No" --> DONE["PO Updated:\nPARTIALLY_RECEIVED / RECEIVED"]
    VER --> DONE
```

### Key Rules & Safeguards
- **Universal No Self-Approval**: `approvedById !== createdById` enforced on PR approval, PO approval, and GRN discrepancy verification across **all** roles (including `ADMIN`).
- **Duplicate GRN Prevention**: Every GRN submission carries a client-generated `idempotencyKey` (unique constraint) and checks remaining open PO item quantities inside `SELECT ... FOR UPDATE`.
- **Split GRN Posting & Discrepancy Verification**:
  - `acceptedQty` (capped at `orderedQty - receivedAcceptedQty`) posts immediately to `StockBalance` on `STOREKEEPER` GRN confirmation, incrementing `PurchaseOrderItem.receivedAcceptedQty` and writing `StockMovement(GRN_IN)`.
  - Any `damagedQty`, `rejectedQty`, or `excessQty` enters `DISCREPANCY_PENDING` for verification by `INVENTORY_MANAGER` or `ADMIN` (not the GRN receiver).
  - For **excess**, the verifier can either **approve into stock** (updating `StockBalance`, Global WAC, `PurchaseOrderItem`, and `StockMovement(GRN_IN)`) or **mark returned to supplier**. Damaged/rejected items are marked returned to supplier or written off with a linked `DefectLog`.
- **Partial Delivery**: Undelivered quantities (`orderedQty - receivedAcceptedQty`) stay open on `PARTIALLY_RECEIVED` POs across multiple GRNs.
- **Global WAC Recalculation**: On GRN stock posting for `acceptedQty > 0` (or verified `excessDecision = APPROVED_INTO_STOCK`), lock `Product` (`SELECT ... FOR UPDATE`), sum existing on-hand quantity `Q_old` across all `StockBalance` rows, and update `Product.weightedAvgCost = Q_old > 0 ? ((Q_old * WAC_old) + (acceptedQty * poUnitCost)) / (Q_old + acceptedQty) : poUnitCost`. WAC never updates on damaged/rejected quantities or PR/PO steps.

---

## 4. Workflow 3: Material Issue & Material Return

### Material Issue (Threshold-Governed)
1. `STOREKEEPER` (or `INVENTORY_MANAGER`/`ADMIN`) selects an active warehouse, recipient department, and **active** products (`qty > 0`, `product.status === ACTIVE`). Inactive products and inactive warehouses are rejected (`400/409`).
2. Server checks `idempotencyKey` uniqueness, computes `totalQty` and `totalEstimatedValue` using `product.weightedAvgCost`, and compares against `SystemSetting` (`issueQtyThreshold`, `issueValueThreshold`):
   - **Below/Equal Threshold (`requiresApproval = false`)**: Inside `prisma.$transaction`, sort `(warehouseId, productId)`, create missing `StockBalance` rows via `INSERT ... ON CONFLICT DO NOTHING`, acquire parameterized `SELECT ... FOR UPDATE` locks, verify `quantityOnHand >= issuedQty` for every line item, deduct `StockBalance`, and create `MaterialIssue(status = COMPLETED)` + `MaterialIssueItem` + `StockMovement(ISSUE_OUT)`. Any line failure rolls back the entire transaction.
   - **Above Threshold (`requiresApproval = true`)**: Create `MaterialIssue(status = PENDING_APPROVAL)` without modifying `StockBalance` or creating `StockMovement`.
3. **Large Issue Approval (`POST /api/inventory/issues/[id]/resolve`)**:
   - `INVENTORY_MANAGER` or `ADMIN` (not the creator — universal `assertNotSelfApproval`) approves or rejects.
   - On approval, execute inside `prisma.$transaction`: verify products remain `ACTIVE`, lock `StockBalance`, verify `quantityOnHand >= issuedQty`, deduct stock, write `StockMovement(ISSUE_OUT, performedById = issue.issuedById, approvedById = actor.id)`, and mark `COMPLETED`.

### Material Return
1. User selects an existing **`COMPLETED`** `MaterialIssue` (unlinked returns and returns against `PENDING_APPROVAL`/`REJECTED` issues are **rejected**).
2. System verifies for each line: `returnQty > 0` and `issueItem.returnedQty + returnQty <= issueItem.issuedQty`.
3. Inside `prisma.$transaction`:
   - Lock `StockBalance(productId, issue.warehouseId)` and `MaterialIssueItem`.
   - Increment `MaterialIssueItem.returnedQty += returnQty`.
   - Increment `StockBalance.quantityOnHand += returnQty`.
   - Create `MaterialReturn` + `MaterialReturnItem` + `StockMovement(RETURN_IN, delta = +returnQty)`.

---

## 5. Workflow 4: Stock Adjustments (Normal, Damaged, Lost)

1. `STOREKEEPER` (or `INVENTORY_MANAGER`/`ADMIN`) submits an adjustment request (`ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `DAMAGED`, or `LOST`) with mandatory `reason`.
2. Server calculates `estimatedValue = quantity * product.weightedAvgCost` and compares against `SystemSetting`:
   - `requiresAdminApproval = (quantity > adjustmentQtyThreshold) || (estimatedValue > adjustmentValueThreshold)`.
3. **Approval Gate**:
   - Normal adjustments (`requiresAdminApproval == false`): `INVENTORY_MANAGER` or `ADMIN` (not requester) approves.
   - High-impact adjustments (`requiresAdminApproval == true`): **Only `ADMIN`** (not requester) can approve.
4. **Atomic Posting on Approval**:
   - Lock `StockBalance`; for outward types (`ADJUSTMENT_OUT`, `DAMAGED`, `LOST`), verify `quantityOnHand >= quantity` (prevent negative stock).
   - Update `StockBalance`, append `StockMovement`, and record `AuditLog`.

---

## 6. Workflow 5: Inter-Warehouse Stock Transfer

1. **Request (`REQUESTED`)**: `INVENTORY_MANAGER` or `STOREKEEPER` selects `sourceWarehouseId !== destinationWarehouseId` and item quantities.
2. **Approval (`APPROVED`)**: `INVENTORY_MANAGER` or `ADMIN` (not requester) approves.
3. **Dispatch (`DISPATCHED` — In-Transit State)**: Source `STOREKEEPER` confirms dispatch; transaction locks source `StockBalance`, verifies availability, deducts `dispatchedQty`, sets `StockTransfer.status = DISPATCHED`, and appends `StockMovement(TRANSFER_OUT)`.
4. **Receipt (`RECEIVED` / `RECEIVED_WITH_DISCREPANCY`)**: Destination `STOREKEEPER` confirms actual `receivedQty <= dispatchedQty`:
   - Locks destination `StockBalance`, adds `receivedQty`, appends `StockMovement(TRANSFER_IN, delta = +receivedQty)`.
   - Any `transitLossQty = dispatchedQty - receivedQty > 0` requires a `discrepancyReason`, updates `StockTransferItem.transitLossQty`, appends an audit `StockMovement(TRANSIT_LOSS, quantityDelta = 0, auditQty = transitLossQty)`, and creates a `DefectLog` / audit alert for `INVENTORY_MANAGER` & `ADMIN` review.
   - Dashboard & valuation views show **On-Hand Valuation** (`SUM(StockBalance.quantityOnHand * Product.weightedAvgCost)`) and **In-Transit Valuation** (`SUM((dispatchedQty - receivedQty - transitLossQty) * Product.weightedAvgCost)` for `DISPATCHED` transfers) separately.

---

## 7. Workflow 6: Stock Reconciliation

1. Triggered on demand by `ADMIN` or `INVENTORY_MANAGER`.
2. Aggregates `SUM(StockMovement.quantityDelta)` grouped by `(productId, warehouseId)` and compares against `StockBalance.quantityOnHand`.
3. Also sums active `DISPATCHED` transfer items for total `IN_TRANSIT` stock verification.
4. Reports exact match count, any discrepancy rows (expected `0` under normal atomic operation), and persists reconciliation audit trail.

---

## 8. Workflow 7: Q13 Search & Isolated Benchmarking

1. **Catalog Search & Quick Search (`Cmd/Ctrl+K`)**:
   - Client captures `t0 = performance.now()`, fires debounced `GET /api/search/products?...`.
   - Server starts `apiStart = performance.now()`, parses Zod filters + sort (`name | quantity | costPrice | sellingPrice | createdAt | updatedAt`, `asc | desc`), wraps DB query with `dbStart = performance.now()` ... `dbEnd = performance.now()`, returns `{ items, totalCount, timing: { dbMs, apiMs }, searchMethod }`.
   - Client computes `clientMs = performance.now() - t0` and renders badge (`DB: X ms | API: Y ms | Client: Z ms | N matches`).
2. **Isolated Benchmark Lab (`/benchmarks`)**:
   - Admin/User selects dataset scale (`1,000` / `10,000` / `25,000`), method (`INDEXED_BTREE_GIN` vs `UNINDEXED_SEQ_SCAN`), query text/filter profile, and iteration count (e.g., 5 runs + optional cold/warm toggle).
   - Server runs iterations against isolated benchmark tables (never live inventory), computes `min`, `avg`, `median`, `max` for `dbMs`, `apiMs`, `clientMs`, optionally fetches PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` summary, and saves the run to `PerformanceBenchmark`.

---

## 9. Workflow 8: Operational Reporting & Secure Exports (`/reports`, `DEC-21`)

1. All authenticated roles with `REPORTS_VIEW` can filter and preview the 6 live operational reports (`stock`, `valuation`, `movements`, `low_stock`, `purchases`, `user_activity`) with `dbMs`, `apiMs`, and `clientMs` timings.
2. When `format=csv | xlsx | pdf` is requested at `GET /api/reports`:
   - Server enforces `requireAuth(PERMISSIONS.REPORTS_EXPORT)` (`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER` allowed; `STOREKEEPER` rejected with `HTTP 403` and `AuditLog(AUTH_DENIED)`).
   - `sanitizeSpreadsheetCell()` prefixes potentially dangerous formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` on CSV & XLSX exports while preserving legitimate numeric types.
   - Server records `AuditLog(REPORT_EXPORTED)` with report type, format, and row count.

---

## 10. Workflow 9: In-App TQM & Quality Hub (`/tqm`, `DEC-22`)

- **HOQ & Live KPI Strip**: Displays live reconciliation accuracy (`runStockReconciliation()`), 25K indexed vs. unindexed benchmark averages, GRN acceptance rates, open defect counts, and RBAC `AUTH_DENIED` blocks.
- **Interactive FMEA & RPN Calculator**: `ADMIN` and `INVENTORY_MANAGER` update `severity`, `occurrence`, and `detection` (`1..10`), server recomputes `RPN = S × O × D`, persists to `FmeaItem`, and writes `AuditLog(FMEA_UPDATED)`.
- **Defect Checksheet → Pareto → 4M Fishbone**: Live `DefectLog` entries (from GRN damaged/rejected items, transfer `TRANSIT_LOSS`, or manual `POST /api/tqm/defects`) drive Pareto 80/20 cumulative calculations and 4M Fishbone branches (`PEOPLE`, `PROCESS`, `SOFTWARE_CODE`, `INFRASTRUCTURE`). Clean empty states display when zero defects exist.
- **PDCA Improvement Cycles**: Tracks genuine `PLAN -> DO -> CHECK -> ACT -> COMPLETED` interventions linked optionally to `DefectLog` entries and measured before/after metrics.


---

## 10. Complaints & Role-Hierarchy Escalation Workflow (`/complaints`)

1. Any authenticated user opens `/complaints` from the sidebar and selects a category (`PLATFORM_UI_UX`, `PLATFORM_FUNCTIONALITY`, `PRODUCT_QUALITY`, `INVENTORY_INTERNAL`, `SUPPLIER_PROCUREMENT`, `STORE_INTERNAL`, `OTHER`), priority, and description.
2. `resolveComplaintAssignee(category, submitterRole)` automatically determines the handler:
   - `PLATFORM_UI_UX` / `PLATFORM_FUNCTIONALITY` -> `SUPER_ADMIN` (Platform Owner).
   - `PRODUCT_QUALITY` / `INVENTORY_INTERNAL` -> `INVENTORY_MANAGER` for store staff/customers, `ADMIN` for managers/suppliers, and `SUPER_ADMIN` when filed by `ADMIN`.
   - `SUPPLIER_PROCUREMENT` -> `PURCHASE_MANAGER` for store staff, `ADMIN` for managers/suppliers, and `SUPER_ADMIN` when filed by `ADMIN`.
   - `STORE_INTERNAL` / `OTHER` -> `ADMIN` (Store Administrator) for store users/stakeholders, and `SUPER_ADMIN` when filed by `ADMIN`.
3. `POST /api/complaints` persists the `Complaint` (`CMP-YYYYMMDD-XXXX`), records an `AuditLog` entry, and notifies the target role via `notifyRoles()`.
4. Authorized handlers (enforced by `canHandleComplaint()` with store isolation and no-self-resolution) transition status (`OPEN -> IN_REVIEW -> RESOLVED -> CLOSED`) with a required resolution note, notifying the submitter.

## 11. TQM Quality Hub Governance (`/tqm`)

- Sidebar link, dashboard quick-link, `PAGE /tqm`, and `GET /api/tqm` are strictly restricted to **`SUPER_ADMIN` (Platform Owner)**; Store Admins, Managers, and all other users receive `403 — Access Denied` on direct navigation.
- Real operational events (`GRN` damaged/rejected goods and warehouse `StockTransfer` transit losses) continue to feed `DefectLog` automatically in the database so platform-wide TQM analytics remain grounded in actual operational records.
