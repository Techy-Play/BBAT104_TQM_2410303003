# System Architecture — StockFlow

**Project**: StockFlow – Intelligent Inventory & Operations Management System  
**Stack**: Next.js App Router, TypeScript (Strict), React, Tailwind CSS, Auth.js (NextAuth), Prisma ORM, Neon PostgreSQL, Zod, Recharts, Lucide Icons  
**Last Updated**: 2026-12-10

---

## 1. High-Level Architectural Overview

StockFlow follows a **modular monolith** architecture built on Next.js App Router with strict server-side boundaries, transactional PostgreSQL persistence, and instrumented Q13 search telemetry.

```mermaid
flowchart TB
    subgraph Client["Browser Client (React 19 / Next.js App Router)"]
        UI["Enterprise Workspace UI\n(Sidebar, Data Grids, Modals, Toasts)"]
        QS["Global Quick Search (Cmd/Ctrl+K)\nDebounced + performance.now() clientMs"]
        TQM_UI["TQM Hub & Recharts Analytics\n(HOQ, FMEA, Pareto, Fishbone, PDCA)"]
        EXP_UI["Report Export Triggers\n(CSV / XLSX / PDF)"]
    end

    subgraph Server["Next.js Server Layer (Route Handlers & Server Actions)"]
        AUTH["Auth.js Credentials + JWT\n+ DB tokenVersion/isActive Check"]
        RBAC["Server RBAC & Self-Approval Guard\n(assertPermission, assertNotSelfApproval)"]
        VAL["Zod Input Validation\n+ Idempotency Key Guard"]
        TIME["Q13 Timing Middleware\n(apiMs via performance.now())"]
        STK["Atomic Stock Engine\n($transaction + SELECT FOR UPDATE)"]
        Q13["Q13 Search & Benchmark Service\n(dbMs via performance.now())"]
        EXP["Export Generators\n(CSV, ExcelJS, jsPDF)"]
    end

    subgraph DB["Neon PostgreSQL (Prisma ORM)"]
        MASTER["Master Data\n(User, Role, Product, Category, Supplier, Warehouse)"]
        OPS["Transactional Workflows\n(PR, PO, GRN, Issue, Return, Adjustment, Transfer)"]
        LEDGER["Stock Engine Tables\n(StockBalance + Immutable StockMovement)"]
        AUDIT["Governance & TQM\n(AuditLog, DefectLog, PdcaAction, FmeaItem, SystemSetting)"]
        BENCH["Isolated Benchmark Tables\n(1k / 10k / 25k Indexed vs Unindexed + PerformanceBenchmark)"]
    end

    UI --> AUTH
    QS --> TIME
    TQM_UI --> RBAC
    EXP_UI --> EXP
    AUTH --> RBAC --> VAL
    VAL --> STK --> LEDGER
    VAL --> OPS
    TIME --> Q13 --> MASTER
    Q13 --> BENCH
    STK --> AUDIT
    EXP --> MASTER
```

---

## 2. Layer Responsibilities

### 2.1 Presentation Layer (`src/app/`, `src/components/`)
- **Desktop-First Enterprise Layout**: Collapsible left navigation rail, persistent top bar with user role badge, breadcrumb trail, theme toggle (premium light default + optional dark theme), and global `Cmd/Ctrl+K` quick search trigger.
- **Role-Aware UI + Server Enforcement**: UI hides/disables unavailable actions for clarity, while **all authorization is enforced server-side**.
- **Poka-Yoke UX**: Confirmation dialogs on irreversible actions (GRN confirm, PO approve, Adjustment approve, Transfer dispatch/receive), inline Zod form validation, disabled submit buttons during pending mutations with idempotency keys, loading skeletons, and structured empty/error states.
- **Login Page Demo Banner**: Displays the 4 independent demo accounts (`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, `STOREKEEPER`) with clearly labeled dummy credentials and an explicit notice that this is academic demonstration-only functionality.

### 2.2 Security, Authentication & Session Revocation (`src/lib/auth.ts`, `src/lib/rbac.ts`)
- **Auth.js Credentials Provider**: Verifies `email` and `password` against `User.passwordHash` (`bcryptjs`, cost factor >= 10) inside PostgreSQL.
- **JWT Strategy + Revocation Safeguard**:
  - JWT token embeds `userId`, `role`, and `tokenVersion`.
  - On protected server routes/actions, `requireAuth(requiredPermission)` queries `User` by PK (`id`) selecting `{ id, role, isActive, tokenVersion }` (fast PK lookup) and verifies:
    1. `user.isActive === true`
    2. `user.tokenVersion === token.tokenVersion`
    3. `user.role === token.role`
    4. `ROLE_PERMISSIONS[user.role]` includes `requiredPermission`.
  - When an `ADMIN` deactivates a user, resets their password, or changes their role, `User.tokenVersion` increments atomically—invalidating all active JWTs immediately.
- **Rate Limiting & Safe Errors**: Sliding-window / token-bucket rate limiters on `/api/auth/*` and `/api/benchmarks/run` return HTTP `429`. Internal Prisma/DB errors are logged server-side and mapped to safe, generic client messages (`400`, `403`, `404`, `409`, `500`).

### 2.3 Atomic Stock Engine (`src/server/stock-engine.ts`)
- **Single Source of Truth for Stock**:
  - `Product` master holds static attributes and `weightedAvgCost`, never `quantity`.
  - `StockBalance` holds `(productId, warehouseId)` -> `quantityOnHand` (`>= 0`).
  - `StockMovement` is an **append-only immutable ledger** recording every delta, `previousStock`, `resultingStock`, `unitCost`, `referenceDocType`, `referenceDocId`, `performedById`, `approvedById`, and `createdAt`.
- **Concurrency & Deadlock Prevention**:
  - Multi-item operations sort `(warehouseId, productId)` pairs lexicographically, ensure missing `StockBalance` rows exist atomically via parameterized `INSERT ... ON CONFLICT DO NOTHING`, and then acquire row locks via parameterized `SELECT ... FOR UPDATE` inside `prisma.$transaction`.
  - Every `StockBalance` update and `StockMovement` insertion execute inside the same database transaction; any validation or stock-availability failure rolls back the entire transaction cleanly.
  - Idempotency keys (`@unique`) on `GoodsReceipt`, `MaterialIssue`, `MaterialReturn`, and `StockAdjustment` prevent duplicate stock movements on retried or concurrent requests.
  - If two concurrent requests attempt to issue overlapping stock (e.g., 15 and 10 when only 20 exist), the second waits on the row lock, re-reads `quantityOnHand = 5`, and fails cleanly with `409 Conflict: Insufficient stock`.
- **Global Weighted Average Cost (WAC) Update Formula** (per product across all warehouses on confirmed GRN or approved GRN excess):
  $$\text{New WAC} = \frac{(\text{Existing Total On-Hand Qty} \times \text{Current WAC}) + (\text{Accepted Qty} \times \text{PO Unit Cost})}{\text{Existing Total On-Hand Qty} + \text{Accepted Qty}}$$
  *(Acquires `SELECT ... FROM "Product" FOR UPDATE` inside the GRN transaction so concurrent receipts serialize cleanly; when existing quantity is `0`, WAC becomes `PO Unit Cost`, using `Product.costPrice` only as initial fallback.)*

### 2.4 Q13 Search, Telemetry, Loading UX & Isolated Benchmarking (`src/server/search.ts`, `src/server/benchmarks.ts`, `src/app/(dashboard)/benchmarks/`)
- **Three Independent Latency Measurements**:
  1. **Database Query Time (`dbMs`)**: Captured via `performance.now()` wrapping only the parameterized SQL/CTE data query (or isolated benchmark query).
  2. **API Response Time (`apiMs`)**: Captured via `performance.now()` across the full server endpoint handler (`apiStart = performance.now()` through JSON serialization).
  3. **Client Elapsed Time (`clientMs`)**: Captured via `performance.now()` in the browser around `fetch()`, never mislabeled as DB execution time; optionally persisted on benchmark runs via `PATCH /api/benchmarks/[id]/client-timing`.
- **Query Optimization Practices (`src/server/search.ts` + `src/lib/explain-plan.ts`)**:
  - Single-pass CTE with `COUNT(*) OVER()` window count and batched relational detail loading (zero N+1 queries).
  - Composite `BTREE` indexes on `sku`, `barcode`, `categoryId`, `preferredSupplierId`, `status`, `createdAt`, `updatedAt`.
  - PostgreSQL `pg_trgm` GIN index on `Product.name` for case-insensitive substring matching (`ILIKE '%term%'`), plus `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` inspection (`includePlan=1`) parsed recursively by `extractPostgresPlanSummary()`.
- **Global Quick Search (`src/components/quick-search.tsx`) & Saved Search Presets (`PROPOSED`)**:
  - `Ctrl+K` / `Cmd+K` global dialog + dashboard Quick Search card (`DashboardQuickSearchCard`), `180ms` debounce, keyboard `ArrowUp/Down/Enter/Escape`, loading spinner, empty state, and error + retry state.
  - User-scoped `SavedSearchPreset` CRUD (`/api/search/presets`) explicitly badged **`PROPOSED` (awaiting instructor confirmation)** per `DEC-11`.
- **Isolated Benchmark Environment (`src/server/benchmarks.ts`, `prisma/seed-benchmarks.ts`)**:
  - Operational tables (`Product`, `StockBalance`, `StockMovement`) are **never** scanned unindexed or polluted with synthetic 25k-row test fixtures.
  - Three scale-isolated benchmark tables (`benchmark_catalog_1k`, `benchmark_catalog_10k`, `benchmark_catalog_25k`) store reproducible `1,000`, `10,000`, and `25,000` product rows with paired indexed columns (`BTREE` + `pg_trgm` GIN) and unindexed columns on the exact same physical dataset scale, enabling scientifically valid cold/warm latency comparisons (`min`, `avg`, `median`, `max`).
- **Application-Wide Loading & Feedback System (`src/components/ui/loading.tsx`, `loading.tsx` route files, `app/globals.css`)**:
  - Route navigation progress bar (`app-shell.tsx`) + 9 Next.js `loading.tsx` structural route skeletons across `(dashboard)/*`.
  - Shared `LoadingButton` disabling duplicate submissions with inline spinner and loading label across auth, catalog, suppliers, procurement, GRN, inventory, transfers, benchmarks, and admin forms.
  - `TableSkeleton`, `InlineErrorState` (with retry button), `EmptyState`, toast feedback, and `@media (prefers-reduced-motion: reduce)` CSS support.

### 2.5 Analytics, Reporting, Exports & TQM Hub (`src/server/analytics.ts`, `src/server/reports.ts`, `src/server/tqm.ts`)
- **Live Dashboard Analytics (`src/server/analytics.ts`, `src/components/dashboard-analytics.tsx`)**: Recharts movement trend (`Inbound` vs. `Outbound` units from `StockMovement`), Category Valuation (`Global WAC`), 30-day inventory turnover, fast/slow-moving SKU rankings (`ISSUE_OUT`), low-stock watchlist, and recent immutable movements — strictly from PostgreSQL with `EmptyState` fallbacks.
- **Operational Reports & Exports (`src/server/reports.ts`, `src/lib/export-utils.ts`, `/api/reports`, `/reports`)**:
  - 6 live reports (`stock`, `valuation`, `movements`, `low_stock`, `purchases`, `user_activity`) with Zod filter validation and `dbMs`/`apiMs`/`clientMs` timing telemetry.
  - Streams RFC-4180 CSV (with UTF-8 BOM), styled Excel `.xlsx` (`exceljs`), and landscape PDF (`jspdf` + `jspdf-autotable`), sanitizing all cells against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
  - **RBAC (`DEC-21`)**: `STOREKEEPER` has `REPORTS_VIEW` only and receives HTTP `403` (`AUTH_DENIED`) on CSV/XLSX/PDF exports; `ADMIN`, `INVENTORY_MANAGER`, and `PURCHASE_MANAGER` hold `REPORTS_EXPORT`.
- **In-App TQM Hub (`src/server/tqm.ts`, `/api/tqm/*`, `/tqm`)**:
  - **House of Quality (HOQ)**: Maps VOC needs (`VOC-01..05`) to CTQ targets and implemented software Poka-Yoke controls.
  - **FMEA & RPN Calculator**: Interactive `Severity × Occurrence × Detection = RPN` (`1..10` server-validated) linked to Poka-Yoke controls and `DefectLog`.
  - **Defect Checksheet, Pareto (80/20) & 4M Fishbone**: Computed strictly from actual `DefectLog` records (auto-logged by GRN/Transfer discrepancies or authorized `TQM_WRITE` submissions) with zero fabricated seed defects (`DEC-22`).
  - **PDCA Tracker & Live KPI Monitor**: Tracks real `PLAN -> DO -> CHECK -> ACT -> COMPLETED` cycles alongside live `runStockReconciliation()`, 25K indexed vs. unindexed benchmarks, GRN acceptance rates, and RBAC `AUTH_DENIED` blocks.

---

## 3. Proposed Directory Structure (`TQM/Project/`)

```text
TQM/Project/
├── .github/workflows/ci.yml       # Lint, typecheck, Prisma validate, unit/integration tests
├── docs/                          # 14 synchronized TQM & engineering documents (+ root README.md)
├── prisma/
│   ├── schema.prisma              # Normalized relational schema + pg_trgm migration SQL
│   ├── migrations/                # Versioned SQL migrations
│   └── seed.ts                    # 4 demo users, warehouses, suppliers, products, TQM baseline
├── src/
│   ├── app/
│   │   ├── (auth)/login/          # Login page + demo credentials panel
│   │   ├── (dashboard)/           # Protected workspace routes
│   │   │   ├── page.tsx           # Dashboard & KPI analytics
│   │   │   ├── products/          # Product master + Q13 advanced search/presets
│   │   │   ├── suppliers/         # Supplier directory & performance
│   │   │   ├── purchases/         # PRs, POs & approvals
│   │   │   ├── receiving/         # GRN creation & discrepancy verification
│   │   │   ├── inventory/         # Issues, returns, adjustments, ledger, reconciliation
│   │   │   ├── warehouses/        # Warehouses, bin locations & transfers
│   │   │   ├── reports/           # Operational reports & CSV/XLSX/PDF exports
│   │   │   ├── benchmarks/        # Q13 isolated performance benchmark lab
│   │   │   ├── tqm/               # TQM Hub (HOQ, FMEA, Checksheet, Pareto, Fishbone, PDCA)
│   │   │   └── admin/             # Users, RBAC visibility, SystemSettings, AuditLog
│   │   └── api/                   # Typed Route Handlers (auth, search, benchmarks, exports, workflows)
│   ├── components/                # Design system primitives, QuickSearch (Cmd+K), Charts, Tables
│   ├── lib/                       # prisma client, auth config, rbac matrix, rate limiter, formatters
│   └── server/                    # Transactional domain services (stock-engine, procurement, search, tqm)
├── tests/                         # Integration & workflow tests (Tests 1–10+)
├── .env.example                   # Safe template without secrets
├── package.json
└── tsconfig.json                  # strict: true
```

---

## 4. Deployment & Environment Architecture

- **Hosting**: Vercel (Next.js App Router serverless functions + static assets).
- **Database**: Neon PostgreSQL (`DATABASE_URL` pooled via Neon PgBouncer for app queries; `DIRECT_URL` direct connection for `prisma migrate`).
- **Environment Variables** (`.env.example` — see [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md)):
  - `DATABASE_URL`
  - `DIRECT_URL`
  - `AUTH_SECRET`
  - `AUTH_URL` / `NEXTAUTH_URL` *(leave unset unless custom domain override is strictly required; `trustHost: true` + `buildSameOriginRedirectUrl()` handle localhost ports & Vercel HTTPS previews dynamically)*
  - `NODE_ENV`
