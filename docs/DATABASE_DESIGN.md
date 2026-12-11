# Database Design — StockFlow

**Database Engine**: PostgreSQL (Neon Serverless)  
**ORM**: Prisma ORM  
**Design Principles**: 3NF relational normalization, strict separation of Product Master vs `StockBalance` vs immutable `StockMovement` ledger, database-level check constraints (`quantity >= 0`), idempotency keys, and Q13-optimized `BTREE` + `pg_trgm` GIN indexes.  
**Last Updated**: 2026-12-10

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ AuditLog : "performs"
    User ||--o{ SavedSearchPreset : "owns"
    User ||--o{ PurchaseRequest : "requests"
    User ||--o{ PurchaseOrder : "prepares"
    User ||--o{ GoodsReceipt : "receives"
    User ||--o{ StockAdjustment : "submits"
    User ||--o{ StockTransfer : "initiates"
    User ||--o{ MaterialIssue : "issues"
    User ||--o{ PerformanceBenchmark : "runs"

    Category ||--o{ Product : "classifies"
    Supplier ||--o{ Product : "preferred_for"
    Supplier ||--o{ PurchaseOrder : "fulfills"

    Warehouse ||--o{ WarehouseLocation : "contains"
    Warehouse ||--o{ StockBalance : "stores"
    Warehouse ||--o{ StockMovement : "tracks"
    Product ||--o{ StockBalance : "held_in"
    Product ||--o{ StockMovement : "logged_in"

    PurchaseRequest ||--o{ PurchaseRequestItem : "has"
    PurchaseRequest ||--o| PurchaseOrder : "converts_to"
    PurchaseOrder ||--o{ PurchaseOrderItem : "has"
    PurchaseOrder ||--o{ GoodsReceipt : "received_via"
    GoodsReceipt ||--o{ GoodsReceiptItem : "contains"
    PurchaseOrderItem ||--o{ GoodsReceiptItem : "verified_by"

    MaterialIssue ||--o{ MaterialIssueItem : "issues"
    MaterialIssue ||--o{ MaterialReturn : "referenced_by"
    MaterialReturn ||--o{ MaterialReturnItem : "returns"
    MaterialIssueItem ||--o{ MaterialReturnItem : "tracks_returned"

    StockTransfer ||--o{ StockTransferItem : "moves"
    Warehouse ||--o{ StockTransfer : "source_of"
    Warehouse ||--o{ StockTransfer : "destination_of"

    FmeaItem ||--o{ DefectLog : "relates_to"
    DefectLog ||--o{ PdcaAction : "triggers"
```

---

## 2. Core Entities & Data Dictionary

### 2.1 Identity, RBAC & Governance
1. **`User`**
   - `id` (UUID, PK), `email` (Unique), `name`, `passwordHash` (`bcryptjs`), `role` (Enum: `ADMIN | INVENTORY_MANAGER | PURCHASE_MANAGER | STOREKEEPER`), `isActive` (Boolean, default `true`), `tokenVersion` (Int, default `1` — incremented to revoke active JWTs), `createdAt`, `updatedAt`.
2. **`SystemSetting`**
   - `id` (String PK, singleton `'GLOBAL'`), `currencyCode` (default `'INR'`), `currencySymbol` (default `'₹'`), `adjustmentQtyThreshold` (Int, default `25`), `adjustmentValueThreshold` (Decimal(12,2), default `10000.00`), `issueQtyThreshold` (Int, default `25`), `issueValueThreshold` (Decimal(12,2), default `10000.00`), `updatedById` (FK -> `User`), `updatedAt`.
3. **`AuditLog`**
   - `id` (UUID, PK), `entityType`, `entityId`, `action` (`CREATE | UPDATE | APPROVE | REJECT | DISPATCH | RECEIVE | AUTH_DENIED | USER_DEACTIVATE | ...`), `actorId` (FK -> `User`), `reason` (nullable), `beforeJson` (JSONB), `afterJson` (JSONB), `ipAddress`, `createdAt`.
   - Index: `(entityType, entityId, createdAt DESC)`, `(actorId, createdAt DESC)`.

### 2.2 Master Data (Products, Categories, Suppliers, Warehouses)
4. **`Category`**
   - `id` (UUID, PK), `code` (Unique), `name` (Unique), `description`, `createdAt`.
5. **`Supplier`**
   - `id` (UUID, PK), `code` (Unique), `name`, `contactPerson`, `email`, `phone`, `address`, `leadTimeDays` (Int), `status` (`ACTIVE | INACTIVE`), `createdAt`, `updatedAt`.
6. **`Product`** *(No mutable stock quantity column here)*
   - `id` (UUID, PK), `sku` (Unique), `barcode` (Unique, nullable), `name`, `description`, `categoryId` (FK -> `Category`), `preferredSupplierId` (FK -> `Supplier`, nullable), `unit` (`PCS | KG | BOX | LTR | MTR | SET`), `costPrice` (Decimal(12,2) — opening/reference cost), `weightedAvgCost` (Decimal(12,4) — initialized to `costPrice`, updated on GRN confirmation), `sellingPrice` (Decimal(12,2)), `minStockLevel` (Int, default `10`), `reorderQty` (Int, default `50`), `status` (`ACTIVE | INACTIVE | DISCONTINUED`), `createdById` (FK -> `User`), `createdAt`, `updatedAt`.
7. **`Warehouse`**
   - `id` (UUID, PK), `code` (Unique), `name` (Unique), `address`, `isActive` (Boolean), `createdAt`, `updatedAt`.
8. **`WarehouseLocation`**
   - `id` (UUID, PK), `warehouseId` (FK -> `Warehouse`), `code`, `zone`, `description`.
   - Unique Constraint: `UNIQUE(warehouseId, code)`.

### 2.3 Stock State & Immutable Movement Ledger
9. **`StockBalance`**
   - `id` (UUID, PK), `productId` (FK -> `Product`), `warehouseId` (FK -> `Warehouse`), `defaultLocationId` (FK -> `WarehouseLocation`, nullable), `quantityOnHand` (Int, `CHECK >= 0`), `updatedAt`.
   - Unique Constraint: `UNIQUE(productId, warehouseId)`.
10. **`StockMovement`** *(Append-only ledger; `UPDATE`/`DELETE` prohibited at application layer)*
    - `id` (UUID, PK), `movementNumber` (Unique, e.g. `MOV-2026-000001`), `productId` (FK -> `Product`), `warehouseId` (FK -> `Warehouse`), `locationId` (FK -> `WarehouseLocation`, nullable), `type` (Enum: `OPENING_STOCK | GRN_IN | ISSUE_OUT | RETURN_IN | ADJUSTMENT_IN | ADJUSTMENT_OUT | DAMAGED_OUT | LOST_OUT | TRANSFER_OUT | TRANSFER_IN | TRANSIT_LOSS`), `quantityDelta` (Int — signed `+`/`-`; `0` for `TRANSIT_LOSS` audit entries), `auditQty` (Int, nullable — records non-balance audit quantity such as transit loss units), `previousStock` (Int, `>= 0`), `resultingStock` (Int, `>= 0`), `unitCost` (Decimal(12,4)), `referenceDocType` (`PRODUCT_INIT | GRN | MATERIAL_ISSUE | MATERIAL_RETURN | ADJUSTMENT | TRANSFER`), `referenceDocId` (UUID), `referenceCode` (String), `reason`, `batchNumber` (nullable), `expiryDate` (nullable), `performedById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `createdAt`.
    - Reconciliation invariant per `(productId, warehouseId)`:
      $$\sum \text{StockMovement.quantityDelta} = \text{StockBalance.quantityOnHand}$$
      *(Note: `TRANSIT_LOSS` records `quantityDelta = 0` and `auditQty = transitLossQty` on destination warehouse so physical loss is logged in the ledger without double-deducting `StockBalance`, since `TRANSFER_OUT` already deducted full `dispatchedQty` from the source warehouse.)*

### 2.4 Procurement & Goods Receiving (PR → PO → GRN)
11. **`PurchaseRequest`**
    - `id` (UUID, PK), `prNumber` (Unique), `warehouseId` (FK -> `Warehouse`), `idempotencyKey` (Unique nullable), `status` (`DRAFT | PENDING_APPROVAL | APPROVED | REJECTED | CONVERTED`), `notes`, `requestedById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `approvedAt`, `rejectionReason`, `createdAt`, `updatedAt`.
12. **`PurchaseRequestItem`**
    - `id` (UUID, PK), `prId` (FK -> `PurchaseRequest`), `productId` (FK -> `Product`), `requestedQty` (Int, `CHECK > 0`), `estimatedUnitCost` (Decimal(12,2)).
    - Unique Constraint: `UNIQUE(prId, productId)`.
13. **`PurchaseOrder`**
    - `id` (UUID, PK), `poNumber` (Unique), `prId` (FK -> `PurchaseRequest`, Unique nullable), `supplierId` (FK -> `Supplier`), `warehouseId` (FK -> `Warehouse`), `idempotencyKey` (Unique nullable), `status` (`DRAFT | PENDING_APPROVAL | APPROVED | PARTIALLY_RECEIVED | RECEIVED | CANCELLED`), `expectedDeliveryDate`, `totalAmount` (Decimal(14,2)), `createdById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `approvedAt`, `rejectionReason`, `notes`, `createdAt`, `updatedAt`.
14. **`PurchaseOrderItem`**
    - `id` (UUID, PK), `poId` (FK -> `PurchaseOrder`), `productId` (FK -> `Product`), `orderedQty` (Int, `CHECK > 0`), `receivedAcceptedQty` (Int, default `0`, `CHECK >= 0`), `unitCost` (Decimal(12,2)).
    - Unique Constraint: `UNIQUE(poId, productId)`.
15. **`GoodsReceipt` (GRN)**
    - `id` (UUID, PK), `grnNumber` (Unique), `poId` (FK -> `PurchaseOrder`), `warehouseId` (FK -> `Warehouse`), `idempotencyKey` (Unique — Poka-Yoke duplicate GRN prevention), `status` (`CONFIRMED | DISCREPANCY_PENDING | DISCREPANCY_RESOLVED`), `receivedById` (FK -> `User`), `verifiedById` (FK -> `User`, nullable), `receivedAt`, `verifiedAt`, `notes`.
16. **`GoodsReceiptItem`**
    - `id` (UUID, PK), `grnId` (FK -> `GoodsReceipt`), `poItemId` (FK -> `PurchaseOrderItem`), `productId` (FK -> `Product`), `orderedQtySnapshot` (Int), `receivedQty` (Int, `>= 0`), `acceptedQty` (Int, `>= 0`), `damagedQty` (Int, `>= 0`), `rejectedQty` (Int, `>= 0`), `excessQty` (Int, `>= 0`), `discrepancyStatus` (`NONE | PENDING_VERIFICATION | APPROVED_EXCESS | RETURNED_OR_WRITTEN_OFF`), `excessDecision` (`NONE | PENDING | APPROVED_INTO_STOCK | RETURNED_TO_SUPPLIER`), `defectDecision` (`NONE | PENDING | RETURNED_TO_SUPPLIER | WRITTEN_OFF`), `discrepancyNotes`, `batchNumber` (nullable), `expiryDate` (nullable).

### 2.5 Inventory Operations & Inter-Warehouse Transfers
17. **`MaterialIssue`**
    - `id` (UUID, PK), `issueNumber` (Unique), `warehouseId` (FK -> `Warehouse`), `recipientDepartment`, `recipientName`, `idempotencyKey` (Unique), `status` (`PENDING_APPROVAL | COMPLETED | REJECTED`), `requiresApproval` (Boolean), `totalQty` (Int), `totalEstimatedValue` (Decimal(14,2)), `issuedById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `approvedAt` (nullable), `rejectionReason` (nullable), `notes`, `issuedAt`.
18. **`MaterialIssueItem`**
    - `id` (UUID, PK), `issueId` (FK -> `MaterialIssue`), `productId` (FK -> `Product`), `issuedQty` (Int, `CHECK > 0`), `returnedQty` (Int, default `0`, `CHECK <= issuedQty`), `unitCost` (Decimal(12,4)).
19. **`MaterialReturn`**
    - `id` (UUID, PK), `returnNumber` (Unique), `issueId` (FK -> `MaterialIssue`), `warehouseId` (FK -> `Warehouse`), `idempotencyKey` (Unique), `reason`, `returnedById` (FK -> `User`), `returnedAt`.
20. **`MaterialReturnItem`**
    - `id` (UUID, PK), `returnId` (FK -> `MaterialReturn`), `issueItemId` (FK -> `MaterialIssueItem`), `productId` (FK -> `Product`), `returnQty` (Int, `CHECK > 0`).
21. **`StockAdjustment`**
    - `id` (UUID, PK), `adjNumber` (Unique), `warehouseId` (FK -> `Warehouse`), `productId` (FK -> `Product`), `type` (`ADJUSTMENT_IN | ADJUSTMENT_OUT | DAMAGED | LOST`), `quantity` (Int, `CHECK > 0`), `estimatedValue` (Decimal(12,2)), `requiresAdminApproval` (Boolean), `idempotencyKey` (Unique), `reason`, `status` (`PENDING | APPROVED | REJECTED`), `requestedById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `rejectionReason`, `createdAt`, `resolvedAt`.
22. **`StockTransfer`**
    - `id` (UUID, PK), `transferNumber` (Unique), `sourceWarehouseId` (FK -> `Warehouse`), `destinationWarehouseId` (FK -> `Warehouse`, `CHECK != sourceWarehouseId`), `idempotencyKey` (Unique nullable), `dispatchIdempotencyKey` (Unique nullable), `receiveIdempotencyKey` (Unique nullable), `status` (`REQUESTED | APPROVED | DISPATCHED | RECEIVED | RECEIVED_WITH_DISCREPANCY | REJECTED`), `rejectionReason`, `notes`, `requestedById` (FK -> `User`), `approvedById` (FK -> `User`, nullable), `dispatchedById` (FK -> `User`, nullable), `receivedById` (FK -> `User`, nullable), `requestedAt`, `approvedAt`, `dispatchedAt`, `receivedAt`.
23. **`StockTransferItem`**
    - `id` (UUID, PK), `transferId` (FK -> `StockTransfer`), `productId` (FK -> `Product`), `requestedQty` (Int, `CHECK > 0`), `dispatchedQty` (Int, default `0`), `receivedQty` (Int, default `0`), `transitLossQty` (Int, default `0`), `discrepancyReason` (nullable).

### 2.6 Q13 Search, Benchmarking & TQM Hub Entities
24. **`SavedSearchPreset`** *(Proposed 5th Q13 Feature)*
    - `id` (UUID, PK), `userId` (FK -> `User`), `name`, `filtersJson` (JSONB), `sortBy`, `sortOrder`, `createdAt`.
25. **`BenchmarkCatalog1k` / `BenchmarkCatalog10k` / `BenchmarkCatalog25k`** *(Three Scale-Isolated Benchmark Tables)*
    - Identical schema per scale (`1,000`, `10,000`, `25,000` rows): `id`, `skuIndexed` (BTREE), `skuPlain` (no index), `barcodeIndexed` (BTREE), `barcodePlain` (no index), `nameIndexed` (GIN `gin_trgm_ops`), `namePlain` (no index), `categoryCodeIndexed` (BTREE), `categoryCodePlain` (no index), `costPriceIndexed` (BTREE), `costPricePlain` (no index), `stockQty`, `status`, `createdAt`.
    - Guarantees scientifically fair indexed vs. non-indexed scan comparison on the **exact** target row count (`1k`, `10k`, or `25k`) without touching live `Product` records.
26. **`PerformanceBenchmark`**
    - `id` (UUID, PK), `datasetSize` (`1000 | 10000 | 25000`), `searchMethod` (`INDEXED_BTREE_GIN | UNINDEXED_SEQ_SCAN`), `filterProfile`, `queryText`, `iterations` (Int), `isWarmRun` (Boolean), `resultCount` (Int), `minDbMs`, `avgDbMs`, `medianDbMs`, `maxDbMs`, `avgApiMs`, `avgClientMs`, `executedById` (FK -> `User`), `createdAt`.
27. **`FmeaItem`**
    - `id` (UUID, PK), `processStep`, `failureMode`, `potentialEffect`, `potentialCause`, `severity` (1–10), `occurrence` (1–10), `detection` (1–10), `rpn` (`severity * occurrence * detection`), `pokaYokeControl`, `mitigationAction`, `ownerRole`, `updatedAt`.
28. **`DefectLog`**
    - `id` (UUID, PK), `defectCode` (Unique), `module`, `title`, `description`, `rootCauseCategory` (`PEOPLE | PROCESS | SOFTWARE_CODE | INFRASTRUCTURE`), `severity` (`LOW | MEDIUM | HIGH | CRITICAL`), `status` (`OPEN | IN_PROGRESS | RESOLVED | VERIFIED`), `fmeaItemId` (FK -> `FmeaItem`, nullable), `reportedById` (FK -> `User`), `createdAt`, `resolvedAt`.
29. **`PdcaAction`**
    - `id` (UUID, PK), `cycleName`, `planText`, `doText`, `checkText`, `actText`, `baselineMetric`, `targetMetric`, `measuredMetric`, `status` (`PLAN | DO | CHECK | ACT | COMPLETED`), `defectLogId` (FK -> `DefectLog`, nullable), `ownerId` (FK -> `User`), `createdAt`, `updatedAt`.

---

## 3. Q13 Indexing Strategy

| Table | Index Name | Columns & Type | Purpose |
| :--- | :--- | :--- | :--- |
| `Product` | `Product_sku_key` | `(sku)` `UNIQUE BTREE` | Exact SKU lookup & duplicate Poka-Yoke |
| `Product` | `Product_barcode_key` | `(barcode)` `UNIQUE BTREE` | Instant barcode scan lookup |
| `Product` | `Product_name_trgm_idx` | `(name gin_trgm_ops)` `GIN` | Fast case-insensitive substring search (`ILIKE '%term%'`) |
| `Product` | `Product_cat_status_idx` | `(categoryId, status)` `BTREE` | Filtered catalog queries |
| `Product` | `Product_supplier_idx` | `(preferredSupplierId)` `BTREE` | Supplier filter queries |
| `Product` | `Product_created_idx` | `(createdAt DESC, id)` `BTREE` | Deterministic pagination sorting |
| `Product` | `Product_updated_idx` | `(updatedAt DESC, id)` `BTREE` | Recently-updated sorting |
| `Product` | `Product_prices_idx` | `(weightedAvgCost, sellingPrice)` `BTREE` | Price sorting & range filters |
| `StockBalance` | `StockBalance_wh_qty_idx` | `(warehouseId, quantityOnHand)` `BTREE` | Warehouse filter & low-stock detection |
| `StockMovement` | `StockMovement_prod_wh_time_idx` | `(productId, warehouseId, createdAt DESC)` `BTREE` | Fast product ledger & turnover queries |
