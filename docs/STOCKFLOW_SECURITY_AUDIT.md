# StockFlow — Security & Multi-Tenant Isolation Audit

**Branch:** `feat/engineering-upgrade`  
**Latest Commit:** `27212f2f80daf11276ff1c46de80db6600a185ea`  
**Audit Date:** 2026-12-14  

---

## 1. Authentication & Session Controls

- **Auth.js v5 Credentials + JWT:** Password verification via `bcryptjs` against `User.passwordHash`.
- **Session Revocation (`tokenVersion`):** Every `requireAuth()` call validates the JWT `tokenVersion` against PostgreSQL `User.tokenVersion`, `User.isActive`, and `Store.status`. Role updates, password changes, user deactivation, and store suspension immediately invalidate active sessions.
- **Demo Credentials Guard (REL-03):** Demo credentials on `/login` are displayed only when `ENABLE_DEMO_PANEL` / Preview flag permits and are suppressed in Production (`VERCEL_ENV === "production"`). No real credentials or secrets are committed to the repository.
- **HTTP Security Headers (REL-05):** `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` configured in `next.config.ts`.
- **Rate Limiting (REL-07):** Distributed Upstash Redis REST sliding-window rate limiting on login, exports, benchmarks, and write endpoints, with graceful in-memory fallback.

---

## 2. Role-Based Access Control & Universal Dual Control

- **Dynamic RBAC (`src/lib/rbac.ts`):** 8 predefined roles (`SUPER_ADMIN`, `ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, `STOREKEEPER`, `BILLING_CASHIER`, `TQM_AUDITOR`, `B2B_CUSTOMER`, `SUPPLIER`) plus store-scoped `CUSTOM` roles.
- **Super Admin Boundary:** `SUPER_ADMIN` holds `PLATFORM_*` governance and read-only audit/TQM oversight (`PRODUCT_WRITE`, `POS_SELL`, `ADMIN_USERS_MANAGE`, `INVOICE_APPROVE` are `false`).
- **Store Admin Boundary:** Store Admins cannot view/modify `SUPER_ADMIN`, cannot assign `PLATFORM_*` permissions to custom roles, and cannot access other stores' custom roles or settings (`src/app/api/admin/roles/**`, `src/app/api/admin/settings/route.ts`).
- **Universal No-Self-Approval (`assertNotSelfApproval`):** Enforced server-side across PRs, POs, GRN discrepancy verification, Material Issues, Stock Adjustments, Warehouse Transfers, B2B Customer Orders, and M5 Supplier Invoice variance approvals.

---

## 3. Multi-Tenant Isolation Hardening (M14.5 + Phase 2 Audit)

All store-owned resources (`Product`, `Category`, `Supplier`, `Warehouse`, `StockBalance`, `StockMovement`, `PurchaseRequest`, `PurchaseOrder`, `GoodsReceipt`, `SupplierInvoice`, `MaterialIssue`, `MaterialReturn`, `StockAdjustment`, `StockTransfer`, `PosSale`, `DefectLog`, `PdcaAction`, `SystemSetting`) enforce `storeId` isolation via `requireStoreScope(actor)` and `assertRecordStore(actor, record.storeId, ...)`.

### Phase 2 Hardening Fixes (`9ecb8e9`)
1. `GET /api/suppliers/[id]` — added `assertRecordStore(actor, supplier.storeId, "supplier")` IDOR guard.
2. `createProductOp` — verifies `category.storeId`, `preferredSupplier.storeId`, and `openingWarehouse.storeId` belong to the actor's store.
3. `createPurchaseOrderOp` & `createGoodsReceiptOp` — verifies `supplier`, `warehouse`, `products`, and `po` belong to `actor.storeId`.
4. `dispatchStockTransferOp` & `receiveStockTransferOp` — enforces `actor.storeId === transfer.storeId`.
5. `createMaterialIssueOp` & `createStockAdjustmentOp` — enforces store-scoped warehouse/product checks and per-store thresholds via `getStoreSettings(storeId)`.
6. `/api/admin/roles/**` & `/api/admin/settings` — blocks `PLATFORM_*` permission assignment by Store Admins and isolates `SystemSetting` (`STORE_<storeId>`) and `CustomRole` per store.
7. `src/server/tqm.ts` & `/api/tqm/**` — scopes `DefectLog` and `PdcaAction` reads/mutations by `storeId`.
8. `/supplier` internal dispatch view — filters `supplierDispatch` by `requireStoreScope(actor)`.
9. M5 `/api/purchases/invoices/**` & M10 `/api/notifications/history` — enforce `storeId` on AP invoices and `session.user.id` ownership on notification history/clear-read.

All cross-store attack vectors are covered by `tests/milestone14-tenant-isolation.integration.test.ts`, `tests/milestone5-ap-invoices.integration.test.ts`, and `tests/milestone10-notification-centre.integration.test.ts`.
