# STOCKFLOW — MASTER ENGINEERING, PRODUCT & QUALITY UPGRADE PLAN

**Project:** StockFlow — Intelligent Inventory & Operations Management System  
**Course:** BBAT104 — Fundamentals of Total Quality Management (Amrapali University)  
**Assigned Quality Objective:** Q13 — Faster Search & Retrieval  
**Prepared By:** Principal Architecture & Engineering Review (Planning Only — Zero Code Changes Executed)  
**Repository Baseline Reviewed:** `C:\Users\Lokesh\Desktop\TQM\Project` (as of `2026-12-14`)

> **Scope & Honesty Standard:** Every classification (`IMPLEMENTED`, `PARTIAL`, `MISSING`, `NEEDS REVIEW`) in this document is grounded directly in inspection of existing source files, Prisma schema/migrations, API routes, UI components, and tests. No unverified tests, future outcomes, or fabricated KPI numbers are claimed as achieved facts.

---

## 1. Executive Summary

StockFlow is an operational inventory, procurement, warehouse, reporting, and Total Quality Management (TQM) web application built with **Next.js 15 App Router**, **TypeScript (`strict`)**, **PostgreSQL (Neon)**, **Prisma 6 ORM**, and **Auth.js v5**. Its core inventory engine already implements strong foundational controls: serialized `SELECT ... FOR UPDATE` row locking in deterministic `(warehouseId, productId)` order, immutable `StockMovement` ledger entries, Global Weighted Average Cost (`WAC`) updates serialized on `Product`, universal `assertNotSelfApproval()`, Q13 search (`pg_trgm` GIN + BTREE indexing + `EXPLAIN ANALYZE` benchmarks), and an unfabricated TQM Quality Hub (`HOQ`, `FMEA`, empty-state `Checksheet`, `Pareto`, `Fishbone`, `PDCA`).

Following the latest RBAC & Stakeholder addition (`20261214090000_dynamic_rbac_and_stakeholder_portals`), StockFlow now includes the database structures, dynamic permission resolver, role builder UI, six stakeholder demo accounts (`mega3ac`, `manager1`, `cashier1`, `auditor1`, `client1`, `vendor1`) alongside `purchase1` & `storekeeper1`, and minimum viable workflows for POS Billing (`/pos`), B2B Customer Orders (`/customer`), and Supplier Dispatch Notices (`/supplier`).

However, systematic engineering review reveals **critical hardening, verification, and product gaps** before claiming commercial readiness:
1. **Verification Debt (`HIGH`):** The 37 unit tests pass, but live PostgreSQL **integration tests and end-to-end browser QA have NOT yet been executed** against Dynamic Custom Roles, `POS_SALE_OUT` ledger deductions, B2B Customer data isolation, Supplier dispatch non-mutation guarantees, and `TQM_AUDITOR` read-only enforcement.
2. **Permission Granularity & Enforcement Drift (`HIGH`):** Several existing API handlers and UI controls still check coarse permissions or legacy `Role` assumptions (e.g., `PRODUCT_DELETE` defined in `rbac.ts` but deactivation uses `PRODUCT_WRITE`; internal APIs like `inventory/adjustments` and `purchases` still use synchronous in-memory `checkRateLimit()` rather than distributed Upstash Redis).
3. **Procurement Lifecycle Break (`MEDIUM`):** PR -> PO -> Partial GRN & Discrepancy Verification work cleanly, but **3-Way Supplier Invoice Matching and Payment Tracking** are missing.
4. **POS & B2B Commercial Polish (`MEDIUM`):** POS and Customer Orders generate `invoiceNumber` and B2B CSV downloads, but lack branded PDF Tax Invoices, payment status tracking, POS returns/voids, and warehouse receiving alerts when a vendor submits a `SupplierDispatch`.
5. **Q13 & Reporting FMEA Open Actions (`MEDIUM`):** Reports silently cap at `500` rows (`300` for purchases/activity) without truncation banners (`FM-01`, RPN 245); `sku`/`barcode` partial `ILIKE` misses `pg_trgm` GIN indexing (`FM-03`, RPN 150).

This Master Plan defines a **14-milestone (`M0`–`M13`) phased upgrade roadmap** focused on hardening, completing missing operational links, closing open FMEA actions, and running full verification without breaking existing functionality.

---

## 2. Existing Application Overview

StockFlow operates as a full-stack monolith on Next.js App Router (`src/app/`) backed by a shared Neon PostgreSQL database via Prisma ORM (`prisma/schema.prisma`):
- **Presentation & Layouts:** Uses Next.js App Router route groups `(auth)` (`/login`) and `(dashboard)` (`/`, `/products`, `/suppliers`, `/purchases`, `/receiving`, `/inventory`, `/warehouses`, `/pos`, `/customer`, `/supplier`, `/benchmarks`, `/reports`, `/tqm`, `/admin`), plus standalone PWA `/offline`. Client interactivity uses React 19 with `AppShell` (`SidebarProvider`, collapsible monochrome navigation, light/dark system theme parity, `QuickSearch` Cmd/Ctrl+K modal, `NavigationProgress`, `LoadingButton`, toast queue).
- **Domain Services (`src/server/`):** Business rules and Prisma transactions are encapsulated in modular server files: `stock-engine.ts`, `catalog.ts`, `procurement.ts`, `inventory-ops.ts`, `transfers.ts`, `reconciliation.ts`, `search.ts`, `benchmarks.ts`, `reports.ts`, `analytics.ts`, `tqm.ts`, and `rbac-service.ts`.
- **Cross-Cutting Guards (`src/lib/`):** Authentication (`auth.ts`, `auth.config.ts`), RBAC (`rbac.ts`), Zod schemas & typed domain error mapper (`validations.ts`), rate limiting (`rate-limit.ts`), CSP/security headers (`security-headers.ts`), formula-safe CSV/XLSX/PDF export builders (`export-utils.ts`), safe origin-preserving redirect helper (`redirect-url.ts`).

---

## 3. Technology Stack & Versions (Observed from `package.json`)

| Layer | Technology | Observed Version | Notes |
|---|---|---|---|
| Framework | Next.js (App Router + Turbopack dev) | `^15.3.1` (`15.5.29` build runtime) | SSR Server Components + Route Handlers |
| Language | TypeScript (`strict` mode) | `^5.8.2` | `tsc --noEmit` enforced cleanly |
| UI Runtime | React / React DOM | `^19.1.0` | Client + Server Components |
| Styling & Primitives | Tailwind CSS v4 (`@tailwindcss/postcss`), Radix UI, Lucide | `^4.1.3` / `^0.487.0` | Monochrome light/dark enterprise tokens |
| Charts & Panels | Recharts, `react-resizable-panels` | `^2.15.3` / `^4.6.0` | Analytics + resizable catalog detail pane |
| Database & ORM | PostgreSQL (Neon pooled/direct) + Prisma ORM | `^6.6.0` (`6.19.3` CLI) | 4 SQL migrations + raw `FOR UPDATE` / `EXPLAIN` queries |
| Authentication | Auth.js / NextAuth (`Credentials` + JWT) | `^5.0.0-beta.25` | `bcryptjs ^3.0.2`, `tokenVersion` check, `trustHost: true` |
| Validation | Zod | `^3.24.2` | Strict API & form payload parsing |
| Exports | ExcelJS, jsPDF, jspdf-autotable | `^4.4.0` / `^4.2.1` / `^5.0.9` | CSV UTF-8 BOM, XLSX, PDF generation |
| Testing | Vitest | `^3.1.1` | 7 unit files (`37` tests) + 6 integration files |

---

## 4. Feature Matrix (`IMPLEMENTED` / `PARTIAL` / `MISSING` / `NEEDS REVIEW`)

| Area / Feature | Status | Codebase Evidence | Key Gaps / Remarks |
|---|---|---|---|
| Auth.js JWT + `tokenVersion` Revocation + `/api/auth/session-reset` | **IMPLEMENTED** | `src/lib/auth.ts`, `middleware.ts`, `api/auth/session-reset` | Accepts email or `@username`; handles stale cookie reset cleanly |
| Dynamic Custom Roles & Permission Builder | **NEEDS REVIEW** | `CustomRole`, `RolePermission`, `rbac-service.ts`, `role-permission-builder.tsx` | Built cleanly & compiled, but needs live integration tests + Browser QA |
| Admin User Management (Search, Dept, Username, Temp PW, `mustChangePassword`) | **PARTIAL** | `admin-console.tsx`, `api/admin/users/**`, `api/account/password` | Self-service password reset triggers forced banner, not hard route redirect lock |
| Six Stakeholder Demo Personas + Existing 2 Roles | **NEEDS REVIEW** | `src/lib/demo-accounts.ts`, `prisma/seed.ts`, `login-form.tsx` | Seeded & gated in Prod; live multi-role workflow QA still pending |
| Product & Category Master + Opening Stock | **IMPLEMENTED** | `catalog.ts`, `products-workspace.tsx`, `api/products/**` | Locks direct stock edits (`FORBIDDEN_PRODUCT_EDIT_KEYS`) |
| Product Delete vs Deactivate Separation | **PARTIAL** | `rbac.ts` (`PRODUCT_DELETE`), `api/products/[id]/route.ts` | `PRODUCT_DELETE` defined in catalog, but API checks `PRODUCT_WRITE` for status changes |
| Supplier Directory & Quality Metrics | **IMPLEMENTED** | `suppliers/page.tsx`, `api/suppliers/**` | Tracks GRN acceptance rate; blocks inactive suppliers on new POs |
| PR & PO Approval Workflows (No Self-Approval) | **IMPLEMENTED** | `procurement.ts`, `purchases-workspace.tsx` | Enforces `assertNotSelfApproval`; active supplier/product checks |
| Supplier Invoicing Verification & AP Payments | **MISSING** | Checked `schema.prisma` & `procurement.ts` | No `SupplierInvoice`, 3-way match (`PO`/`GRN`/`Invoice`), or AP payment ledger |
| Goods Receiving (GRN) + Discrepancy Verification + Global WAC | **IMPLEMENTED** | `procurement.ts`, `receiving-workspace.tsx` | Partial delivery support, hold damaged/excess, serialized `Product FOR UPDATE` WAC |
| Material Issues (Threshold Approval), Returns, Threshold Adjustments | **IMPLEMENTED** | `inventory-ops.ts`, `stock-engine.ts` | Idempotent, atomic row locking, zero negative stock; configurable thresholds |
| Multi-Warehouse 4-Stage Transfers & Transit Loss | **IMPLEMENTED** | `transfers.ts`, `warehouses-workspace.tsx` | Tracks on-hand vs in-transit valuations & `TRANSIT_LOSS` audit entries |
| Ledger Reconciliation Engine | **IMPLEMENTED** | `reconciliation.ts`, `api/inventory/reconcile` | Verifies `SUM(StockMovement.quantityDelta) === StockBalance.quantityOnHand` |
| POS Billing Cashier (`/pos`) | **PARTIAL** | `pos-terminal.tsx`, `api/pos/sales/route.ts` | Live stock check + `POS_SALE_OUT` ledger deduction work; lacks PDF receipt, tax/GST lines & POS returns |
| B2B Customer Portal (`/customer`) | **PARTIAL** | `customer-portal.tsx`, `api/customer/orders/**` | Strictly isolated own orders + CSV invoice; lacks PDF invoice, order cancellation & payment tracking |
| Supplier Portal (`/supplier`) | **PARTIAL** | `supplier-portal.tsx`, `api/supplier/dispatches/route.ts` | Strict `supplierId` isolation + zero stock mutation; warehouse dock UI lacks incoming dispatch badge |
| TQM Auditor Read-Only Access | **NEEDS REVIEW** | `rbac.ts` (`TQM_AUDITOR`), `admin/page.tsx`, workspace pages | Read-only flags wired; needs integration tests proving `403` across every mutation API |
| Q13 Search Filters, Sorting, Quick-Search & Benchmark Lab | **IMPLEMENTED** | `search.ts`, `benchmarks.ts`, `quick-search.tsx` | Live PostgreSQL `EXPLAIN ANALYZE` telemetry; `SavedSearchPreset` marked PROPOSED |
| Operational Reports & CSV/XLSX/PDF Exports | **PARTIAL** | `reports.ts`, `api/reports/route.ts`, `export-utils.ts` | 6 real reports + formula-injection neutralization; silent `500`/`300` row cap (`FM-01`) |
| TQM Quality Hub (HOQ, FMEA, Checksheet, Pareto, Fishbone, PDCA) | **IMPLEMENTED** | `tqm.ts`, `tqm-workspace.tsx` | Real `S*O*D` FMEA, zero fabricated seeded defects (`DEC-22`), clean empty states |
| Audit Logging & Security Headers / PWA | **PARTIAL** | `security-headers.ts`, `pwa-controls.tsx`, `admin-console.tsx` | Audit log UI lacks pagination controls, date/actor filters & diff viewer; CSP allows `'unsafe-inline'` scripts |
| In-App Notifications | **MISSING** | Not present in `schema.prisma` or `src/` | No pending approval alerts, low-stock alerts, or dispatch arrival notifications |

---

## 5. Existing Architecture Assessment

- **Strengths:**
  - Clean separation between Next.js App Router transport (`src/app/api/**` + Server Pages), pure validation (`src/lib/validations.ts`), atomic transactional domain logic (`src/server/**`), and client UI (`src/components/**`).
  - `runStockTransaction()` mitigates serverless Neon Postgres connection pool jitter (`P1001`, `P2024`, `P2028`, `P2034`) via bounded retries strictly on pre-commit transient/doc-number collisions, never retrying business errors or duplicate idempotency keys.
- **Architectural Technical Debt:**
  1. **Mixed Transaction Wrappers:** `tqm.ts` and `rbac-service.ts` do not wrap multi-write mutations in `runStockTransaction()`, risking cold-start `P2028` failures under Neon load.
  2. **Asynchronous Rate-Limiter Inconsistency:** Older admin/inventory/purchase routes call synchronous `checkRateLimit()` (per-serverless-instance memory) instead of `await checkDistributedRateLimit()`.
  3. **Audit Log Scalability:** `AuditLog` UI currently loads a flat 30-row slice without cursor/page navigation or entity-type filtering.
  4. **Customer/Supplier Linkage:** `User.supplierId` binds vendors to `Supplier` cleanly, whereas `B2B_CUSTOMER` binds to `User.id` directly—meaning a future B2B organization with multiple buyer logins would require a dedicated `CustomerAccount` parent entity.

---

## 6. Product & Business Workflow Review

### A. Inventory Lifecycle
`Product Creation -> Receiving (GRN) -> Discrepancy Verification -> Storage -> Issue -> Return -> Adjustment -> Reconciliation`
- **Current Fit:** **Strong.** Every stage enforces server validation, immutable ledger entries, deterministic locking, and zero negative stock.
- **Gaps:** No bin-level multi-location allocation within a warehouse (`WarehouseLocation` exists on `StockBalance.defaultLocationId` and `StockMovement.locationId`, but bins are informational rather than strict bin-by-bin balance ledgers); `PRODUCT_DELETE` permission vs `PRODUCT_WRITE` mismatch.

### B. Procurement Lifecycle
`Requirement -> PR -> Approval -> PO -> Supplier Delivery -> GRN -> Invoice Verification -> Payment Tracking`
- **Current Fit:** `Requirement` through `GRN` (plus `SupplierDispatch` notice) is complete and audited.
- **Critical Gap:** **Supplier Invoice Verification (`3-Way Match`) and Payment Tracking (`Accounts Payable`) are completely missing.** A real commercial inventory system needs to match vendor invoice quantities/rates against `PurchaseOrder` + accepted `GoodsReceipt` totals before recording supplier payment status (`UNPAID`, `PARTIALLY_PAID`, `PAID`).

### C. Sales & Billing Lifecycle
`Product Selection -> Stock Validation -> Customer Billing -> Invoice Generation -> Stock Deduction -> Transaction History`
- **Current Fit:** Core POS flow (`PosSale`) and B2B Order fulfillment (`CustomerOrder`) execute stock validation and atomic ledger deduction cleanly.
- **Gaps:** Missing tax/GST breakdown fields (`subtotal`, `taxRate`, `taxAmount`, `discount`), branded PDF receipt/invoice export for POS & B2B Orders, POS sales return/void workflow (`RETURN_IN` reversal), and invoice payment status tracking on B2B orders.

### D. External Stakeholder Workflows (Portals vs. Read-Only Design)
- **Billing Cashier (`BILLING_CASHIER`):** Needs dedicated `/pos` terminal rather than full `/inventory` access so counter staff cannot adjust stock arbitrarily. **(Separate operational module justified.)**
- **TQM Auditor (`TQM_AUDITOR`):** Read-only access across existing `/products`, `/inventory`, `/purchases`, `/receiving`, `/reports`, `/tqm`, and `/admin` (Audit tab) is **far cleaner and more honest than duplicating 6 separate auditor pages**. Server guards already render UI controls dynamically read-only (`canWrite = false`). **(Shared read-only views via dynamic permissions recommended.)**
- **B2B Customer (`B2B_CUSTOMER`):** Strictly requires an isolated portal (`/customer`) so customers never see supplier costs, `weightedAvgCost`, internal warehouse transfers, or other customers' orders. **(Separate portal mandatory.)**
- **Supplier (`SUPPLIER`):** Requires isolated `/supplier` view scoped strictly by `User.supplierId` to submit non-stock-mutating dispatch notifications. **(Separate portal mandatory.)**
- **Management:** Remains a business beneficiary consuming exported reports & TQM KPIs rather than requiring a distinct login role (or optionally served by a custom read-only role created in Role Builder).

---

## 7. User, Role & Permission Architecture

### Design Decision: Database-Backed `CustomRole` + Normalized `RolePermission` Mapping
Storing permissions in a normalized `RolePermission(roleId, permission)` join table linked to `CustomRole(id, code, name, description, isSystem, isActive, defaultRoute)` alongside legacy `User.role` enum gives three decisive benefits:
1. Indexed reverse lookups (e.g., `countRemainingActiveAdmins` checks `permissions: { some: { permission: "ADMIN_USERS_MANAGE" } }`).
2. Clean migration & backward compatibility with existing Prisma tests using the `Role` enum (`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, `STOREKEEPER`, `BILLING_CASHIER`, `TQM_AUDITOR`, `B2B_CUSTOMER`, `SUPPLIER`, `CUSTOM`).
3. Predefined `PERMISSION_CATALOG` identifiers prevent arbitrary typo strings while enabling module-level "Select All", "Clear", search, and pre-save summary confirmation.

### Recommended Structural Refinements to Complete M2
1. Split `PRODUCT_WRITE` (`products.create`, `products.update`) vs `PRODUCT_DELETE` (`products.deactivate`) across `PATCH /api/products/[id]` and `/products` UI.
2. Enforce **every** API route in `src/app/api/**` uses dynamic `actor.permissions` (via `requireAuth(PERMISSIONS.X)`) rather than direct `actor.role === "ADMIN"` comparisons—specifically review threshold approvals in `src/server/inventory-ops.ts` (`ADJUSTMENT_APPROVE_HIGH` vs hardcoded `"ADMIN"`), `catalog.ts`, `procurement.ts`, and `transfers.ts`!
3. Enforce **mandatory password change** in middleware/layout (`if (actor.mustChangePassword)`) when Admins flag new accounts with temporary passwords, restricting navigation cleanly until updated via `/api/account/password`.
4. Maintain explicit **Audit Trail** for every `CustomRole` create/update/permission-edit/deactivation/delete and `User` create/role-change/deactivation/session-revocation.
5. Keep **no automatic permission inheritance** (flat explicit module checkboxes) so auditors and administrators always see exact effective permissions without hidden inherited escalation.

---

## 8. Six Stakeholder Demo Accounts Plan (`seed.ts` & `/login`)

| Persona | Exact Username | Role Code | Landing Route | Operational Scope & Mandatory Boundary |
|---|---|---|---|---|
| **Store Administrator** | `mega3ac` | `ADMIN` | `/` | All 42 permissions; user/role governance, thresholds, PO/high-adj approvals, audit logs. Cannot self-approve. |
| **Inventory Manager** | `manager1` | `INVENTORY_MANAGER` | `/` | Products, GRN discrepancy verification, adjustments (normal), transfers, reconciliation, B2B fulfillment, TQM write. |
| **Billing Cashier** | `cashier1` | `BILLING_CASHIER` | `/pos` | POS terminal, product availability lookup, create sales & view own receipts. Blocks negative stock & direct stock edits. |
| **TQM Auditor** | `auditor1` | `TQM_AUDITOR` | `/tqm` | Strict read-only: ledger, products, suppliers, purchasing, reports + exports, TQM hub, and `/admin` audit log tab. `403` on all mutations. |
| **B2B Customer** | `client1` | `B2B_CUSTOMER` | `/customer` | Permitted catalog availability, submit B2B orders, view/download **only own** orders & invoices. `403` on internal routes/other customer data. |
| **Supplier** | `vendor1` | `SUPPLIER` | `/supplier` | Linked to `SUP-APEX`; view assigned POs & submit dispatch notices **only**. Never touches stock balances directly. |
| *(Preserved)* Purchase Manager | `purchase1` | `PURCHASE_MANAGER` | `/purchases` | Existing role preserved for PR approvals, PO preparation & supplier management. |
| *(Preserved)* Storekeeper | `storekeeper1` | `STOREKEEPER` | `/receiving` | Existing role preserved for physical GRN dock receipts, issues, returns & transfer dispatch/receipt. |

- **Seeding Safeguard:** `prisma/seed.ts` must continue matching by `email` or `username` and **never overwrite existing user passwords** on repeated runs, while linking `vendor1` to `SUP-APEX` with an initial `APPROVED` PO (`PO-SEED-APEX-01`).
- **Demo UI Gating:** `shouldRenderDemoPanel()` strictly enforces `VERCEL_ENV !== "production"` so production logins never render demo usernames/passwords.

---

## 9. Security Architecture Review & Risk Classification

| Finding ID | Severity | Area | Current State / Risk Observed | Recommended Engineering Fix |
|---|---|---|---|---|
| **SEC-01** | **HIGH** | Role/Portal Server Tests | New portals (`/api/pos/sales`, `/api/customer/orders`, `/api/supplier/dispatches`, `/api/admin/roles/**`) lack automated integration tests proving `TQM_AUDITOR` 403 denials, cross-customer/cross-supplier IDOR blocks, and non-admin escalation blocks. | Add dedicated Vitest integration suite `tests/rbac-and-portals.integration.test.ts` testing every boundary against PostgreSQL. |
| **SEC-02** | **HIGH** | Custom Role Threshold Escalation vs Hardcoded `actor.role` | Need full audit of `inventory-ops.ts` (`resolveAdjustmentOp`), `receiving/grn/[id]/verify`, and `purchases/orders/[id]/resolve` to ensure both custom roles granting `ADJUSTMENT_APPROVE_HIGH` / `PO_APPROVE` AND permission removal work dynamically instead of checking `actor.role === "ADMIN"`. | Refactor every server permission branch inside `src/server/*.ts` to accept `permissions: Set<Permission>` alongside `actor.id`. |
| **SEC-03** | **MEDIUM** | Rate Limiting Split (`FM-02`) | `admin/users`, `admin/roles`, `products`, `inventory`, `purchases`, `transfers`, and `tqm` mutation routes use local `checkRateLimit()` rather than distributed `checkDistributedRateLimit()`. | Standardize all mutation & auth-sensitive APIs onto `await checkDistributedRateLimit(...)` backed by Upstash Redis REST in Vercel Production. |
| **SEC-04** | **MEDIUM** | Mandatory First-Login Password Enforcement | `mustChangePassword` currently shows a dismissible banner in `app-shell.tsx`; a user with a temporary password could continue operating without changing it. | Enforce password-change gate in `(dashboard)/layout.tsx` / `/account/password` route until `mustChangePassword` clears. |
| **SEC-05** | **MEDIUM** | Report Truncation Integrity (`FM-01`) | `reports.ts` caps queries at 500 rows silently. Large compliance audits could overlook truncated records. | Return `isTruncated` + `totalCount` metadata, render explicit UI warning banner, and stream full CSV/XLSX exports within serverless memory bounds. |
| **SEC-06** | **LOW** | Audit Log IP & Diff Visibility | `AuditLog.ipAddress` field exists in Prisma schema (`schema.prisma:229`) but `actor` actions often omit `getClientIp(request.headers)`. `/admin` Audit tab lacks JSON diff drawer. | Capture IP address across auth, user/role, POS, order, and inventory audit entries; add read-only JSON diff inspection modal. |
| **SEC-07** | **LOW** | CSP `'unsafe-inline'` in Production | `security-headers.ts:9` uses `'unsafe-inline'` in `script-src` for Next.js inline hydration chunks. | Evaluate nonce-based CSP if Next.js middleware overhead stays compatible with Vercel Edge/Node runtimes (optional hardening). |

**Mandatory Invariants Preserved:**
- Customers query `{ customerId: actor.id }` strictly (IDOR impossible across `/api/customer/orders`).
- Suppliers query `{ supplierId: actor.supplierId }` and verify PO ownership before creating `SupplierDispatch`; `STOCK` never mutates.
- `TQM_AUDITOR` holds zero write permissions; every denied API/page attempt logs `AuditLog(action: "AUTH_DENIED")`.
- Universal `assertNotSelfApproval(requesterId, actorId)` preserved across PR, PO, Issue, Adjustment, GRN Discrepancy, Transfer, and B2B Customer Order approval.

---

## 10. Database & Data Integrity Review

- **Verified Strong Controls:** Foreign keys (`onDelete: Restrict` across stock/user ledgers preventing accidental history orphan cascades), unique constraints (`sku`, `barcode`, `email`, `username`, `CustomRole.code`/`name`, `idempotencyKey` on POS/CustomerOrder/Dispatch/GRN/Issue/Return/PR/PO/Transfer), PostgreSQL non-negative balance checks inside `applyStockMovements`, and `Product` `FOR UPDATE` lock during Global WAC updates.
- **Targeted Database Improvements Recommended (Minimal & Non-Destructive):**
  1. **GIN Trigram Indexes on `Product.sku` & `Product.barcode` (`FM-03`):** Add explicit `CREATE INDEX IF NOT EXISTS "Product_sku_trgm_idx" ON "Product" USING GIN ("sku" gin_trgm_ops)` and `"Product_barcode_trgm_idx"` in a forward migration so wildcard `ILIKE` search never falls back to sequential scans.
  2. **Procurement 3-Way Invoice Schema Additions (`M5`):** Add `SupplierInvoice` + `SupplierPayment` models linked to `PurchaseOrder` (`onDelete: Restrict`) so accounts verification & payment status are persisted without touching `StockBalance`.
  3. **Tax & Return Fields on POS & Customer Orders (`M6`/`M7`):** Add nullable/defaulted `taxRate`, `taxAmount`, `paymentStatus`, and `PosReturn` (linked to `PosSale` + `RETURN_IN` ledger reversal) cleanly via additive migrations.
  4. **In-App `Notification` Table (`M9`):** Optional lightweight table `(userId, roleCode, title, message, linkHref, isRead, createdAt)` for approval/dispatch/low-stock queues.

---

## 11. UI/UX Improvement Plan

Keep StockFlow's clean monochrome + restraint semantic badge design system (`#F7F8FA` / `#090909`, `shadcn/ui` `SidebarProvider`, crisp borders, `LoadingButton`, route skeletons). High-value incremental UX improvements:
1. **POS & B2B Branded Print/PDF Invoices:** Add clean printable PDF invoice views using existing `jspdf` + `jspdf-autotable` from both POS Billing History (`cashier1`) and B2B Orders (`client1`).
2. **Audit Log Explorer Enhancements (`/admin`):** Add server-backed pagination (`Prev / Next`), date range & action/actor filters, CSV export (`ADMIN_AUDIT_VIEW`), and a JSON before/after modal.
3. **Notification Bell & Actionable Queue Counts:** Subtle header notification popover showing pending approvals (PR/PO/Adjustments/Issues), incoming `SupplierDispatch` notices on dock (`/receiving`), and low-stock items for authorized roles only.
4. **Enforced First-Login Password Reset Screen:** Dedicated clean modal/page when `mustChangePassword === true` rather than a dismissible banner.
5. **Receiving Screen (`receiving-workspace.tsx`):** Surface unread `SupplierDispatch` shipment references alongside matching Open POs so Storekeepers cross-check vendor challans during physical GRN intake.
6. **Table & Mobile Ergonomics:** Ensure wide tables (`POS`, `Roles & Permissions`, `Audit Logs`, `Inventory Ledger`) preserve sticky/horizontal scroll hints and accessible `aria-label` attributes on `390×844` mobile viewports.

---

## 12. TQM & Q13 Compliance Assessment

- **Official Q13 Features (Verified Implemented):**
  1. **Search Filters:** Keyword, Category, Supplier, Warehouse, Stock State (`IN_STOCK` / `LOW_STOCK` / `OUT_OF_STOCK`), Status, Created/Updated date ranges (`src/server/search.ts`).
  2. **Sorting Options:** Bidirectional `asc`/`desc` sorting on Name, Quantity, Cost Price, Selling Price, Created Date, Updated Date with deterministic `p."id"` tie-breaker.
  3. **Dashboard Quick-Search:** `Ctrl+K` / `Cmd+K` global palette + Dashboard card covering Products, Suppliers, POs, GRNs, Transfers (`src/components/quick-search.tsx`) gated cleanly by `SEARCH_AND_BENCHMARK`.
  4. **Database Query Optimization:** PostgreSQL CTE aggregation + `pg_trgm` GIN + BTREE indexing + live `EXPLAIN ANALYZE` plan telemetry + isolated 1K/10K/25K Benchmark Lab (`/benchmarks`).
  - *Scope Boundary Preserved:* **Saved Search Presets** (`SavedSearchPreset`) remain explicitly flagged **PROPOSED** pending instructor confirmation and are not presented as an officially assigned Q13 requirement.
- **TQM Frameworks & Honesty Verification:**
  - Live `HOQ`, `FMEA`, `Checksheet`, `Pareto`, `4M Fishbone`, and `PDCA` work cleanly in `/tqm` (`src/server/tqm.ts`).
  - Zero fabricated operational defect counts or synthetic improvement percentages (`DEC-22` empty state preserved).
  - Open source-code FMEA items `FM-01` (500-row report cap), `FM-02` (distributed rate limiting), `FM-03` (`sku`/`barcode` trigram indexing), `FM-04` (standardized >=5-char rejection reasons), and `FM-08` (mandatory transfer shortage notes) directly shape Milestones `M4`, `M5`, `M9`, and `M11`.

---

## 13. New Product Capabilities Evaluation

| Capability | Business Purpose | Current Status | DB Changes | UI / Security / Complexity | Recommendation |
|---|---|---|---|---|---|
| 1. Dynamic RBAC & Role Builder | Eliminate 4-role rigidity | Implemented (needs E2E test) | Already in `20261214...` | Permission audit on `server/*.ts`; Medium | **Essential (Harden & Test)** |
| 2. Admin User Management | Lifecycle governance & temp PW | Implemented | Already in `User` | Enforce first-login PW reset gate; Low | **Essential (Polish)** |
| 3. Six Stakeholder Demo Accounts | End-to-end live evaluation | Seeded (needs live QA) | Already seeded | Strict Prod gating (`VERCEL_ENV`); Low | **Essential (Verify)** |
| 4. Billing Cashier & POS | Walk-in/online sales w/ stock lock | Partial (`PosSale` works) | Optional `PosReturn` & tax cols | Add PDF receipt + POS return; Medium | **Essential for `cashier1`** |
| 5. TQM Auditor Portal | Tamper-resistant read-only review | Partial (uses shared pages) | None | Add audit log pagination/export + tests; Low | **Essential for `auditor1`** |
| 6. B2B Customer Portal | Isolated ordering & invoice access | Partial (`CustomerOrder` works) | Payment status cols optional | Add PDF invoice & cancel pending; Medium | **Essential for `client1`** |
| 7. Supplier Portal | Vendor PO tracking & dispatch notice | Partial (`SupplierDispatch` works) | None | Show arrival badge in `/receiving`; Low | **Essential for `vendor1`** |
| 8. Advanced Reporting & Truncation Fix | Accurate large-scale exports (`FM-01`) | Partial (500-row cap) | None | Truncation banner + full export; Medium | **High Value (Closes `FM-01`)** |
| 9. Notification System | Operational alerts for queues/low stock | Missing | `Notification` model | Header bell popover + count API; Medium | **Optional Expansion** |
| 10. Improved Audit History UI | Compliance search, diff & export | Partial (top 30 flat list) | None (`AuditLog.ipAddress` exists) | Filter/paginate/export/diff modal; Low | **High Value for `auditor1`/`mega3ac`** |
| 11. Procurement 3-Way Invoice & AP | Close Purchase -> Invoice -> Payment gap | Missing | `SupplierInvoice`, `Payment` | Procurement Invoices tab; Medium-High | **Product Expansion (Phase M5)** |
| 12. Inventory Analytics | Deeper turnover & slow/dead-stock KPIs | Implemented (`analytics.ts`) | None | Optional category/warehouse filter; Low | **Optional Expansion** |

---

## 14. Prioritised Implementation Roadmap (`M0` – `M13`)

| Milestone | Priority / Complexity | Objective & Existing Files Affected | Dependencies & DB Changes | Key Tasks & Acceptance Criteria |
|---|---|---|---|---|
| **M0 — Assessment & Baseline Lock** | **Critical** / Low | Verify current git state, unit suite, and existing Neon snapshot (`37/37` unit tests baseline). Files: `tests/*`, `prisma/migrations/*`. | None. DB clean. | Run existing `test:integration` against dev branch DB to capture current passing baseline before starting upgrades. **Risk:** Running against wrong DB; mitigate via `.env` verification. |
| **M1 — Architecture & Database Index Hardening** | **High** / Low | Close FMEA `FM-03` & unify `runStockTransaction`. Files: `prisma/migrations/*`, `src/server/tqm.ts`, `src/server/rbac-service.ts`. | Forward SQL migration adding GIN `pg_trgm` indexes on `Product.sku` & `Product.barcode`. | Wrap multi-step TQM/RBAC writes in `runStockTransaction()`. **Accept:** `EXPLAIN ANALYZE` shows index usage on partial `sku`/`barcode` lookup; `pg_trgm` tests pass. |
| **M2 — Dynamic RBAC Audit & Fine-Grained Enforcement** | **Critical** / Medium | Replace every remaining static `actor.role === "ADMIN"` server/UI check with dynamic `actor.permissions`, separate `PRODUCT_DELETE`, and enforce `mustChangePassword` lock. Files: `src/server/{inventory-ops,procurement,transfers,catalog}.ts`, `src/app/api/products/[id]/route.ts`, `src/app/(dashboard)/layout.tsx`. | M0, M1. No DB change. | Separate `PRODUCT_DELETE` for deactivation; convert adjustment threshold escalation (`ADJUSTMENT_APPROVE_HIGH`) & approval guards to check live `permissions`. **Accept:** Custom roles cleanly gain/lose individual module actions without modifying code; `mustChangePassword` blocks navigation until changed. |
| **M3 — Stakeholder Demo Verification & Audit Suite** | **Critical** / Medium | Add automated PostgreSQL integration tests proving isolation & rules for all 6 demo personas + Purchase Manager/Storekeeper. Files: new `tests/milestone9-rbac-and-portals.integration.test.ts`. | M2. No DB change. | Test: Custom role create -> assign -> permission revoke invalidates session; `cashier1` oversell returns 409; `client1` cannot fetch another customer order; `vendor1` cannot access other vendor POs or increment stock; `auditor1` receives 403 on all POST/PATCH/DELETE. **Accept:** 100% integration tests pass with 0 skips. |
| **M4 — Inventory Workflow Polish (`FM-04`, `FM-08`)** | **Medium** / Low | Standardize >=5-char rejection reasons across all reject endpoints & require transit shortage notes. Files: `src/lib/validations.ts`, `src/server/transfers.ts`, `src/components/warehouses-workspace.tsx`. | M2. No DB change. | Reject blank/short rejection/shortage reasons consistently (`400`). **Accept:** Transfer loss & reject validations pass unit + integration tests. |
| **M5 — Procurement 3-Way Invoice & AP Tracking + Receiving Dispatch Visibility** | **Medium** / High | Complete Procurement Lifecycle (`PO -> GRN -> Vendor Invoice -> Payment Tracking`) and surface incoming `SupplierDispatch` notices in `/receiving`. Files: `prisma/schema.prisma`, `src/server/procurement.ts`, `src/components/purchases-workspace.tsx`, `src/components/receiving-workspace.tsx`. | M2. New models: `SupplierInvoice`, `SupplierPayment`. | Record vendor invoice vs accepted GRN totals, flag price/qty variance, track payment status (`UNPAID`/`PAID`), display vendor `DSP-*` challans on `/receiving`. **Accept:** Invoice cannot exceed PO/GRN without variance note; full transaction & audit logs recorded. |
| **M6 — POS Billing Enhancements (PDF Receipt, Tax, Returns)** | **High** / Medium | Make Billing Cashier (`/pos`) commercially complete with tax breakdown, printable PDF receipts, and POS return/void (`RETURN_IN`). Files: `prisma/schema.prisma`, `src/app/api/pos/**`, `src/components/pos-terminal.tsx`, `src/lib/export-utils.ts`. | M2, M3. Additive columns (`subtotal`, `taxAmount`) + `PosReturn` model. | Add PDF invoice generation (`jspdf`), tax calculation, and POS return restocking atomically via ledger. **Accept:** POS return never exceeds sold qty; ledger reconciliation remains 100% matched. |
| **M7 — B2B Customer & Supplier Portal Refinements** | **Medium** / Medium | Add Customer PDF invoice download, self-cancellation of unapproved orders, and payment status view; clean Supplier dispatch tracking status update on GRN arrival. Files: `src/components/customer-portal.tsx`, `src/app/api/customer/**`, `src/server/procurement.ts`. | M2, M3. Additive `paymentStatus` on `CustomerOrder`. | On GRN confirmation for a PO, transition matching open `SupplierDispatch` rows to `RECEIVED_BY_WAREHOUSE`. **Accept:** Strict isolation verified for both `client1` and `vendor1`. |
| **M8 — TQM Auditor Experience & Audit Trail Explorer** | **High** / Low | Empower `auditor1` and `mega3ac` with full paginated Audit Log filtering, JSON before/after inspection, and formula-safe Audit Log CSV/PDF export + IP recording. Files: `src/components/admin-console.tsx`, `src/app/api/admin/audit-logs/route.ts`, API routes adding `getClientIp`. | M2. No DB change. | Support filter by actor/action/date + pagination + export in `/admin`. **Accept:** `auditor1` can search, inspect, and export audit logs with zero write access. |
| **M9 — Reporting & Analytics Scale (`FM-01`)** | **High** / Medium | Eliminate silent `500`-row truncation (`FM-01`, RPN 245) and add truncation metadata + full CSV/XLSX export option & `PosSale`/`CustomerOrder` sales summary metrics. Files: `src/server/reports.ts`, `src/app/api/reports/route.ts`, `src/components/reports-workspace.tsx`. | M6, M7. No DB change. | Return `{ totalAvailable, isTruncated }` on report previews; allow full streaming/chunked download within ceiling; add POS/B2B sales KPIs where accurate. **Accept:** Large datasets warn explicitly in UI rather than silently dropping trailing rows. |
| **M10 — UI/UX Polish & Optional Notifications** | **Low** / Medium | Add optional header Notification Center (pending approvals, vendor dispatches, low stock) + accessibility/responsive sweep (`390×844` and `1280×800`). Files: `src/components/app-shell.tsx`, optional `Notification` model. | M5, M8. Optional `Notification` table. | Verify keyboard navigation, loading skeletons, empty states, and light/dark contrast across new `/pos`, `/customer`, `/supplier`, `/admin` Roles tab. |
| **M11 — Security Hardening (`FM-02`, CSP, Distributed Limits)** | **High** / Low | Convert all remaining `checkRateLimit()` API routes to `await checkDistributedRateLimit(...)` (`FM-02`, RPN 200), verify IP logging, and audit every API against RBAC checklist. Files: `src/app/api/**`, `src/lib/rate-limit.ts`. | M2. No DB change. | Ensure Upstash Redis env vars are optional-safe locally and active on Vercel Preview/Production. **Accept:** Automated tests prove 429 throttling across distributed rate-limit mock & zero bypasses. |
| **M12 — Performance & Reliability Verification** | **Medium** / Low | Re-run isolated 1K/10K/25K Q13 benchmarks post-`M1` GIN additions, verify ledger reconciliation across all movement types including `POS_SALE_OUT` & `CUSTOMER_ORDER_OUT`. Files: `src/server/benchmarks.ts`, `docs/PERFORMANCE_BENCHMARKS.md`. | M1, M6. No schema change. | Measure cold/warm DB timings honestly without fabricating numbers; update benchmark docs only with observed results. |
| **M13 — Final QA, Staging & Production Readiness** | **Critical** / Medium | Full regression (`typecheck`, `lint`, `test:unit`, `test:integration`, `build`), live Vercel Preview browser walkthrough across all 8 roles, `VERCEL_ENV=production` verification (zero demo creds), and final documentation update (`REQUIREMENTS_REGISTER.md`, `CHANGELOG.md`, `USER_MANUAL.md`). | All prior milestones. | Zero console/hydration errors, 100% ledger reconciliation, Preview QA sign-off before any Production deploy. |

---

## 15. Cross-Cutting Dependencies & Risks

| Risk | Probability / Impact | Mitigation Strategy |
|---|---|---|
| Breaking existing StockFlow workflows while refactoring coarse role checks | Medium / High | Run existing unit + integration suites after every milestone (`M2`–`M6`); preserve `ROLE_PERMISSIONS` fallback cleanly. |
| Re-running `prisma migrate diff` dropping custom `pg_trgm` GIN indexes | High / High | Always inspect generated `migration.sql` for unintended `DROP INDEX` statements before running `prisma migrate deploy` (observed in current session!). |
| Ledger drift from POS or B2B order deductions | Low / Critical | Route 100% of POS/B2B stock changes exclusively through `applyStockMovements` inside `runStockTransaction`; verify with `runStockReconciliation()`. |
| Upstash Redis latency slowing API routes under outage | Low / Medium | Keep existing 1500ms `AbortSignal.timeout` + graceful in-memory fallback (`[RATE_LIMIT_FALLBACK]`). |
| Scope creep ("feature bloat") diluting BBAT104 Q13 focus | Medium / Medium | Treat `M5` AP Invoices & `M10` Notification Center as modular extensions AFTER stabilizing `M0`–`M4` + `M6`–`M9`. |

---

## 16. Master Release Acceptance Criteria

1. `npm run typecheck`, `npm run lint`, `npx prisma validate`, `npm run test:unit`, `npm run test:integration`, and `npm run build` all pass with zero skipped/disabled assertions.
2. All 6 stakeholder demo accounts (`mega3ac`, `manager1`, `cashier1`, `auditor1`, `client1`, `vendor1`) + `purchase1` & `storekeeper1` authenticate on Preview, render permission-accurate navigation/dashboards, and pass live IDOR & non-mutation checks.
3. Custom roles created/edited in `/admin` dynamically control UI buttons/routes and invalidate stale JWT sessions cleanly via `tokenVersion`.
4. Production environment (`VERCEL_ENV === "production"`) strictly hides demo login credentials.
5. `runStockReconciliation()` reports `0` discrepancies across `OPENING_STOCK`, `GRN_IN`, `ISSUE_OUT`, `RETURN_IN`, `ADJUSTMENT_*`, `TRANSFER_*`, `POS_SALE_OUT`, and `CUSTOMER_ORDER_OUT`.
6. Official Q13 features (`Search Filters`, `Sorting Options`, `Quick-Search`, `DB Indexing`) operate verified & benchmarked, with `Saved Search Presets` kept strictly labeled `PROPOSED`.

---

## 17. Recommended Implementation Execution Order

Execute strictly in dependency-safe increments, stopping for targeted verification at each gate:
1. **Immediate Stabilization Gate (`M0 -> M1 -> M2 -> M3 -> M11`):** Run integration baseline, apply `FM-03` GIN indexes + `runStockTransaction` alignment, close remaining `actor.role` permission checks (`PRODUCT_DELETE`, threshold approvals), enforce `mustChangePassword`, unify distributed rate limits (`FM-02`), and pass comprehensive RBAC/Portal PostgreSQL integration tests.
2. **Core Operations & Auditor Polish (`M4 -> M8 -> M9`):** Standardize rejection/shortage reasons (`FM-04`, `FM-08`), upgrade `/admin` Audit Log explorer for `auditor1`/`mega3ac`, and fix silent `500`-row report truncation (`FM-01`).
3. **Commercial Completeness (`M6 -> M7`):** Add POS PDF receipts/returns and B2B Customer PDF invoice/cancel/status views plus `/receiving` dispatch notice indicators.
4. **Optional Product Expansion (`M5 -> M10`):** Add Procurement 3-way Invoice & AP Payment tracking and optional Notification Center only if approved for scope.
5. **Release Validation (`M12 -> M13`):** Benchmark verification, full live Preview QA across all roles, and Production promotion checklist.
