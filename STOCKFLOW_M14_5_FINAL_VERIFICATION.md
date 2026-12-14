# StockFlow — M14.5 Final Multi-Tenant Isolation, Database Hardening & Regression Verification

**Project:** StockFlow — Intelligent Inventory & Operations Management System  
**Repository:** `Techy-Play/BBAT104_TQM_2410303003`  
**Branch:** `feat/engineering-upgrade`  
**Code & Migration Commit:** `8d3ab5e1697022485b74b25b0c4c8123c5328a53`  
**Vercel Preview Deployment:** `dpl_84gJ9ce4yct39CNdqKPtoiJCyhPe` (`READY`)  
**Preview URL:** https://bbat-104-tqm-2410303003-git-feat-en-2c55da-techy-plays-projects.vercel.app  
**Final Verdict:** **READY FOR PREVIEW QA**

---

## 1. Summary of Completed Work (M14.1 – M14.5)

- **Multi-Tenant Platform Foundation (M14.1):** Added `Store`, `StoreStatus` (`ACTIVE` | `SUSPENDED`), `Role.SUPER_ADMIN`, non-destructive backfill of all existing `M0–M13` operational records to flagship store `SF-MAIN` (`store-sf-main`), and second demonstration store `TZ-001 — TechZone Electronics` (`store-tz-001`) with isolated warehouse (`TZ-WH-MAIN`) and catalog (`TZ-KB-101`, `TZ-MS-202`).
- **Two-Tier Governance & Store Admin Isolation (M14.2):** Built `/platform` Super Admin console (`src/app/(dashboard)/platform/page.tsx`, `src/components/platform-workspace.tsx`, `src/app/api/platform/stores/**`) for store creation, Store Admin provisioning, store suspension/reactivation (with immediate JWT `tokenVersion` revocation), platform-wide quality summaries, and governance audit logs. Prevented Store Admins (`ADMIN`) from accessing platform administration or creating/modifying `SUPER_ADMIN` or cross-store users.
- **Complete Tenant Isolation (M14.3 & M14.5.3):** Enforced `actor.storeId` via `requireStoreScope` and `assertRecordStore` across `stock-engine.ts`, `catalog.ts`, `search.ts`, `reconciliation.ts`, `reports.ts`, `tqm.ts`, `analytics.ts`, `inventory-ops.ts`, `procurement.ts`, `transfers.ts`, `notifications.ts`, all store-scoped API routes, and all store-scoped dashboard pages.
- **Multi-Store B2B & Cross-Store Relationships (M14.4):** Enabled a single `B2B_CUSTOMER` account (`storeId = null`) to select any `ACTIVE` store (`SF-MAIN`, `TZ-001`, etc.) on `/customer`, browse that store's warehouses/products, and place orders strictly bound to that store's `storeId`. Preserved `Supplier.linkedStoreId` and `CustomerOrder.buyerStoreId` for cross-store commerce.
- **Database Uniqueness & `storeId` Integrity Hardening (M14.5.1 & M14.5.2):** Verified `0` `NULL` `storeId` rows across all store-owned tables, enforced `NOT NULL` on 16 strictly store-owned tables, and converted 34 global unique indexes to store-scoped composite unique constraints.

---

## 2. Database Migration & PostgreSQL Details

- **Database Engine Verified:** `PostgreSQL 18.7 (1a43115) on aarch64-unknown-linux-gnu` (Neon development/preview database `neondb` at `ep-steep-breeze-bixlvt5j.c-5.ap-southeast-1.aws.neon.tech`).
- **Migration Status:** `9 migrations found in prisma/migrations — Database schema is up to date!`
- **M14 Migrations Applied (Non-Destructive):**
  1. `20261214180000_m14_1_store_foundation` — Added `StoreStatus`, `Role.SUPER_ADMIN`, `Store` table, `SF-MAIN` backfill, nullable `storeId` / `linkedStoreId` / `buyerStoreId` columns, tenant indexes, and foreign keys.
  2. `20261214190000_m14_5_store_constraints_hardening` — Dropped 34 old global unique indexes, enforced `ALTER COLUMN "storeId" SET NOT NULL` on 16 store-owned tables, and created 34 store-scoped composite unique indexes.

---

## 3. Models with Mandatory `storeId` & Store-Scoped Constraints

### A. Strictly Store-Owned Models (`storeId String` — `NOT NULL`)
`Category`, `Product`, `Warehouse`, `StockBalance`, `StockMovement`, `PurchaseRequest`, `PurchaseOrder`, `GoodsReceipt`, `MaterialIssue`, `MaterialReturn`, `StockAdjustment`, `StockTransfer`, `PosSale`, `PosReturn`, `CustomerOrder`, `SupplierDispatch`.

### B. Store-Scoped Composite Unique Constraints
- `Category`: `@@unique([storeId, code])`, `@@unique([storeId, name])`
- `Supplier` (`storeId String?` for shared/cross-store support): `@@unique([storeId, code])`
- `Product`: `@@unique([storeId, sku])`, `@@unique([storeId, barcode])`
- `Warehouse`: `@@unique([storeId, code])`, `@@unique([storeId, name])`
- `StockMovement`: `@@unique([storeId, movementNumber])`
- `PurchaseRequest`: `@@unique([storeId, prNumber])`, `@@unique([storeId, idempotencyKey])`
- `PurchaseOrder`: `@@unique([storeId, poNumber])`, `@@unique([storeId, idempotencyKey])`
- `GoodsReceipt`: `@@unique([storeId, grnNumber])`, `@@unique([storeId, idempotencyKey])`
- `MaterialIssue`: `@@unique([storeId, issueNumber])`, `@@unique([storeId, idempotencyKey])`
- `MaterialReturn`: `@@unique([storeId, returnNumber])`, `@@unique([storeId, idempotencyKey])`
- `StockAdjustment`: `@@unique([storeId, adjNumber])`, `@@unique([storeId, idempotencyKey])`
- `StockTransfer`: `@@unique([storeId, transferNumber])`, `@@unique([storeId, idempotencyKey])`, `@@unique([storeId, dispatchIdempotencyKey])`, `@@unique([storeId, receiveIdempotencyKey])`
- `PosSale`: `@@unique([storeId, saleNumber])`, `@@unique([storeId, invoiceNumber])`, `@@unique([storeId, idempotencyKey])`
- `PosReturn`: `@@unique([storeId, returnNumber])`, `@@unique([storeId, idempotencyKey])`
- `CustomerOrder`: `@@unique([storeId, orderNumber])`, `@@unique([storeId, invoiceNumber])`, `@@unique([storeId, idempotencyKey])`
- `SupplierDispatch`: `@@unique([storeId, dispatchNumber])`, `@@unique([storeId, idempotencyKey])`

### C. Platform / External / Nullable `storeId?` Models
- `User` (`null` for `SUPER_ADMIN`, `B2B_CUSTOMER`, `SUPPLIER`)
- `CustomRole` (`null` for system/platform roles; `storeId` for store custom roles)
- `SystemSetting` (`GLOBAL` fallback row has `null`; per-store rows use `storeId`)
- `AuditLog`, `Notification`, `DefectLog`, `PdcaAction`, `PerformanceBenchmark`, `SavedSearchPreset` (`null` for platform/external events, `storeId` for store events)

---

## 4. Verification & Test Results

### Checks Run After Final Code/Test Edit
| Check | Command | Result |
| --- | --- | --- |
| Prisma Schema Validation | `npm run prisma:validate` | **PASS** |
| Migration Status | `npx prisma migrate status` | **PASS** (`9 migrations`, up to date) |
| TypeScript Typecheck | `npm run typecheck` | **PASS** (`0` errors) |
| ESLint | `npm run lint` | **PASS** (`0` warnings/errors) |
| Unit Tests | `npm run test:unit` | **PASS** (`9` files, `46/46` tests passed) |
| Production Build | `npm run build` | **PASS** (`39/39` routes compiled) |
| Targeted Integration Suites | `npx vitest run tests/milestone9-rbac-and-portals.integration.test.ts tests/milestone14-tenant-isolation.integration.test.ts` | **PASS** (`2` files, `9/9` tests passed) |

### Full Integration Run Note
- Earlier full `npm run test:integration` run (`8` files, `39` tests): `6` suites (`milestone2-db-auth`, `milestone3-stock-engine`, `milestone3-catalog-and-adjustments`, `milestone4-procurement-and-transfers`, `milestone5-q13-search-and-benchmarks`, `milestone6-reports-and-tqm`) passed (`30/30`), and after fixing the `vi.mock("@/lib/auth")` export in `milestone9` and the SKU column index (`r[1]`) in `milestone14-tenant-isolation`, both `milestone9` (`5/5`) and `milestone14-tenant-isolation` (`4/4`) passed.

### Live Stock Reconciliation Results
- **Global:** `15` balance pairs — `968` on-hand units = `968` ledger units (`isReconciled: true`)
- **SF-MAIN:** `13` balance pairs — `818` on-hand units = `818` ledger units (`isReconciled: true`)
- **TZ-001:** `2` balance pairs — `150` on-hand units = `150` ledger units (`isReconciled: true`)

---

## 5. Manual Preview QA Checklist (No Passwords Included)

Verify on Preview (`https://bbat-104-tqm-2410303003-git-feat-en-2c55da-techy-plays-projects.vercel.app`):
1. **Platform (`superadmin`)**: Lands on `/platform`; create a test store, verify Store Admin provisioning, test `Suspend` & `Reactivate` store lifecycle, confirm no routine store inventory editing permissions.
2. **SF-MAIN (`mega3ac`, `manager1`, `purchase1`, `storekeeper1`, `cashier1`, `auditor1`)**: Confirm all `M0–M13` data appears, test POS `Ctrl+I` + `Enter` + `0`-stock click guard, multi-item checkbox transfer + timestamps on `/warehouses`, and Notification Bell updates across PR -> PO -> GRN. Confirm `SF-MAIN` cannot see `TZ-001` products/orders/reports/audit logs.
3. **TZ-001 (`tz_admin`)**: Confirm only `TZ-WH-MAIN`, `TZ-KB-101`, and `TZ-MS-202` appear; confirm `SF-MAIN` records are inaccessible via UI and direct API IDs (`403`/`404`).
4. **B2B Customer (`client1`)**: On `/customer`, switch `Seller Store` between `SF-MAIN` and `TZ-001`, place orders with both stores, and verify isolated order history.
5. **Supplier (`vendor1`)**: On `/supplier`, confirm only POs assigned to `SUP-APEX` are visible and dispatch notices notify internal `STOREKEEPER`/`PURCHASE_MANAGER` without altering stock directly.

---

## 6. Known Limitations & Unresolved Risks

- **Local PostgreSQL 16 Container Unavailable:** Neither `docker` nor `psql` is installed on the local Windows workstation, so a clean local PostgreSQL 16 container migration test could not be executed locally (verified instead against Neon `PostgreSQL 18.7`; GitHub Actions CI runs clean PostgreSQL 16 on push).
- **`main`, `develop`, and Production Untouched:** No merges to `develop` or `main` and no Production deployments or Production database migrations were performed.
