# StockFlow — Intelligent Inventory & Operations Management System

**Course**: BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Student Roll Number**: `2410303003`  
**Assigned Quality Goal**: `Q13 – Faster Search & Retrieval`  
**Repository**: `https://github.com/Techy-Play/BBAT104_TQM_2410303003`

---

## Overview

StockFlow is a multi-user inventory operations and TQM platform featuring an **immutable stock movement ledger**, row-locked atomic PostgreSQL transactions, universal dual-control approval enforcement, Q13 indexed search with live query-plan telemetry, scale-isolated `1K` / `10K` / `25K` benchmarking, operational reporting exports (`CSV` / `XLSX` / `PDF`), and an in-app TQM Quality Hub.

### Milestone Progress
| Milestone | Scope | Status |
| :--- | :--- | :--- |
| **M1** | Requirements discovery, system architecture, database ER design, workflows | Complete |
| **M2** | Next.js foundation, Prisma schema + Neon PostgreSQL migrations, Auth.js JWT + `tokenVersion`, RBAC, 4 demo accounts | Complete |
| **M3** | Products, suppliers, atomic stock engine, threshold issues/adjustments, ledger reconciliation | Complete |
| **M4** | PR -> PO -> Partial GRN + discrepancy verification, Global WAC, 4-stage warehouse transfers | Complete |
| **M5 (Q13)** | Q13 advanced search & sorting, `Ctrl+K` quick search, `EXPLAIN ANALYZE` telemetry, isolated `1K`/`10K`/`25K` benchmarks, `PROPOSED` presets, consistent loading UX | Complete |
| **M6** | Live Dashboard Recharts analytics, 6 operational reports + CSV/XLSX/PDF exports, In-App TQM Hub | Complete |
| **M7** | Auth.js host/redirect fix, route loading progress & responsive fixes, deployment checklist, final docs & regression gates | Complete |
| **M8** | Monochrome dark theme, resizable workspaces, StockFlow branding + `login-05` + Demo panel, and installable PWA | Complete |
| **M9–M13** | Dynamic RBAC (`CustomRole`), POS Billing (`Ctrl+I`) & returns, B2B Customer & Supplier Portals, Security Hardening | Complete |
| **M14.1–M14.5** | Multi-tenant Store isolation (`SUPER_ADMIN`, `SF-MAIN`, `TZ-001`), store-scoped constraints & cross-store IDOR hardening | Complete |
| **M5 (AP)** | Supplier Invoice recording, PO + GRN + Invoice 3-way matching, variance holds, non-self-approval, AP payment tracking | Complete |
| **M10 (Alerts)** | Focused role/store Notification Bell + `/notifications` Notification Centre (filters, search, pagination, clear-read) | Complete |
| **M15 (UX & Support)** | Full-viewport `/login` hero + feature slideshow + Gmail Contact form, device TTL cache, Dashboard txn search, `SUPER_ADMIN`-only TQM Hub, role-routed `/complaints` | Complete |

---

## Technology Stack

- **Framework**: Next.js 15 App Router, React 19, TypeScript (`strict: true`), Tailwind CSS v4
- **UI & Charts**: Lucide Icons, Recharts
- **Authentication & Validation**: Auth.js (`next-auth@5.0.0-beta.25` Credentials + JWT + DB `tokenVersion` revocation), `bcryptjs`, Zod
- **Database & ORM**: Neon Serverless PostgreSQL + Prisma ORM (`BTREE` + `pg_trgm` GIN trigram indexing + `CHECK` constraints)
- **Exports**: `exceljs` (`.xlsx`), `jspdf` + `jspdf-autotable` (`.pdf`), UTF-8 BOM CSV with formula-injection sanitization
- **Testing & CI**: Vitest, ESLint, `tsc --noEmit`, GitHub Actions

---

## Repository Structure

```text
TQM/Project/
├── .github/workflows/ci.yml       # CI pipeline: lint, typecheck, Prisma validate, unit tests
├── docs/                          # 14 synchronized engineering & TQM documents
├── prisma/
│   ├── schema.prisma              # Normalized schema + Q13 & benchmark models
│   ├── migrations/                # Versioned SQL migrations (including pg_trgm & CHECK guards)
│   ├── seed.ts                    # Idempotent operational catalog, 4 roles, governance & FMEA seed
│   └── seed-benchmarks.ts         # Idempotent 1K / 10K / 25K isolated benchmark table seeder
├── src/
│   ├── app/
│   │   ├── (auth)/login/          # shadcn login-05 UI with StockFlow mark & academic demo panel
│   │   ├── (dashboard)/           # Protected pages + /dashboard PWA start URL + loading skeletons
│   │   ├── offline/               # Branded static offline fallback page
│   │   └── api/                   # REST endpoints with requireAuth() RBAC & Zod validation
│   ├── components/                # AppShell, PwaProvider, QuickSearch, Resizable & workspaces
│   ├── lib/                       # Auth, RBAC, PWA helpers, rate limiter, export sanitizer, EXPLAIN parser
│   └── server/                    # Atomic stock engine, procurement, 3-way AP, transfers, search, benchmarks, analytics, reports, TQM, notifications
├── public/                        # Web App Manifest, Service Worker (sw.js), brand assets & app icons
└── tests/                         # Unit (54 tests) & live Neon PostgreSQL integration (42 tests) suites (96 total)
```

---

## Local Setup & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure `.env`** (copy from [`.env.example`](.env.example); never commit `.env`):
   - `DATABASE_URL`: Neon pooled (`-pooler`) PostgreSQL connection string (`?sslmode=require`). *(Use separate Neon branches for Preview vs. Production.)*
   - `DIRECT_URL`: Neon direct PostgreSQL connection string for Prisma CLI migrations.
   - `AUTH_SECRET`: Secure random secret (`openssl rand -base64 32`; unique per environment).
   - `AUTH_URL` / `NEXTAUTH_URL`: **Leave unset** locally and on Vercel. `src/lib/auth.config.ts` sets `trustHost: true`, so Auth.js automatically infers the active local port (`:3000`, `:3015`, etc.) or Vercel HTTPS host. Setting `AUTH_URL="http://localhost:3000"` breaks redirects on other ports or deployed URLs.
   - `ENABLE_DEMO_PANEL`: Optional (`"false"` by default). Set to `"true"` **only** on local dev / Vercel Preview for academic viva demos; hard-disabled when `VERCEL_ENV === "production"`.
   - `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`: Optional Upstash Redis REST credentials for global cross-instance rate limiting on login, report exports, and benchmarks (gracefully falls back to in-memory sliding-window limiting when unset).
3. **Node.js Runtime Compatibility**:
   - Target **Node.js `22.x` LTS** locally, in GitHub Actions (`.github/workflows/ci.yml`), and in Vercel Project Settings → Build and Deployment (matching `@types/node` `^22.14.0`).
4. **Apply migrations and seed baseline data**:
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   npm run prisma:seed
   npm run prisma:seed:benchmarks
   ```
5. **Run quality checks and tests**:
   ```bash
   npm run typecheck
   npm run lint
   npm run test:unit         # 11 unit suites (54 tests, no DB required)
   npm run test:integration  # 10 PostgreSQL integration suites (42 tests, requires seeded DB)
   npm run test              # Full suite (21 files, 96 tests)
   npm run build
   npm run dev
   ```

> **Idempotency Retry Behavior (`HTTP 409 Conflict`):** Mutating endpoints (`POST /api/inventory/issues`, `returns`, `adjustments`, `purchases/*`, `receiving/grn`, `warehouses/transfers/*`) enforce `@unique idempotencyKey` and return **`HTTP 409 Conflict`** (`DuplicateIdempotencyError`) on duplicate key submissions rather than replaying a `200`/`201` response, guaranteeing zero duplicate stock deductions or ledger movements.

---

## Multi-Store Roles & Academic Demo Access (`/login`)

StockFlow supports a multi-store architecture with a platform-level `SUPER_ADMIN`, isolated Store Admins (`SF-MAIN` Flagship Store and `TZ-001` TechZone Electronics), operational & auditing roles, dynamic **Custom Roles**, and dedicated B2B Customer & Supplier portals. On local development and Vercel Preview (`VERCEL_ENV !== "production"`), demonstration quick-fill credentials appear on `/login`. In Vercel Production (`https://ihgst-portal.quest`, `VERCEL_ENV === "production"` and `ENABLE_DEMO_PANEL="false"`), the demo panel is hard-disabled.

| Role | Scope | Primary Operational Responsibilities |
| :--- | :--- | :--- |
| **Super Admin** (`SUPER_ADMIN`) | Platform (`/platform`, `/tqm`) | Create/suspend/reactivate stores, provision Store Admins, exclusive TQM Quality Hub oversight, platform-wide audit & escalations |
| **Store Admin** (`ADMIN`) | Store-scoped | Users, custom roles, per-store currency/thresholds, PO approvals, high-impact adjustments, 3-way AP variance approvals & payments |
| **Inventory Manager** (`INVENTORY_MANAGER`) | Store-scoped | Catalog CRUD, normal adjustments, large issues, GRN discrepancy verification, transfers, B2B order approvals, TQM write |
| **Purchase Manager** (`PURCHASE_MANAGER`) | Store-scoped | Suppliers, PR approvals, PO preparation, Supplier Invoice recording (3-way match), report exports |
| **Storekeeper** (`STOREKEEPER`) | Store-scoped | PR requests, physical GRNs, material issues/returns, adjustment requests, transfer dispatch/receipt, view-only reports (`403` export) |
| **Billing Cashier** (`BILLING_CASHIER`) | Store-scoped (`/pos`) | POS checkout (`Ctrl+I` product search), tax/receipts, and verified POS returns |
| **TQM Auditor** (`TQM_AUDITOR`) | Store-scoped (`/`) | Independent read-only inspection of reports/exports, stock movements, and Audit Trail |
| **B2B Customer** (`B2B_CUSTOMER`) | Multi-store (`/customer`) | Browse active stores and place/track wholesale orders from one account |
| **Supplier** (`SUPPLIER`) | Vendor-scoped (`/supplier`) | View assigned Purchase Orders and submit shipment dispatch notices (no direct stock balance access) |
| **Custom Roles** (`CUSTOM`) | Store-scoped | Admin-defined permission bundles dynamically enforced across UI and APIs |

---

## TQM Process & Quality Governance (BBAT104 — Q13)

StockFlow embeds Total Quality Management directly into daily inventory operations rather than treating quality as a separate spreadsheet:

- **Assigned Quality Goal (`Q13 – Faster Search & Retrieval`)**: Multi-field search filters, bi-directional server sorting, `Ctrl+K` Global Quick Search (plus `Ctrl+I` in POS), PostgreSQL `BTREE` + `pg_trgm` GIN trigram indexing, and live `EXPLAIN ANALYZE` benchmarking across isolated `1K` / `10K` / `25K` tables (`/benchmarks`).
- **Poka-Yoke (Mistake-Proofing) Controls**: Zero-negative-stock row locks (`SELECT ... FOR UPDATE`), universal no-self-approval across PR/PO/GRN/Adjustments/Transfers/3-Way AP, `@unique idempotencyKey` duplicate-submission guards (`HTTP 409 Conflict`), and `0`-stock click blocking in POS.
- **TQM & Quality Assurance Hub (`/tqm`)**: Exclusively visible and accessible to the **Platform Owner (`SUPER_ADMIN`)** for platform-wide governance of **House of Quality (HOQ)**, **FMEA & RPN** (`Severity × Occurrence × Detection`), **Defect Checksheets / Pareto (80/20) / 4M Fishbone**, and **PDCA** cycles. Store-level `DefectLog` rows are populated automatically from genuine GRN damaged/rejected deliveries and warehouse transit losses—never fabricated baseline data.
- **Continuous Feedback & Escalations (`/complaints`)**: Role-hierarchy complaint routing channels UI/UX/platform issues directly to `SUPER_ADMIN` and operational/product/procurement issues to `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, or `ADMIN` (escalating Store Admin filings to `SUPER_ADMIN`), feeding PDCA review.

---

## Technical Workflow & Architecture

1. **Authentication & Multi-Tenant Isolation**: Auth.js v5 Credentials + JWT (`tokenVersion` revocation) + server-side RBAC (`requireAuth()`, `requireStoreScope()`). Every store-owned model (`Product`, `Warehouse`, `Supplier`, `PurchaseOrder`, `StockBalance`, `StockMovement`, `Complaint`, etc.) is scoped by `storeId` on the server.
2. **Atomic Inventory & Procurement Pipeline**:
   - **PR → PO → GRN → 3-Way AP**: Purchase Requests (`PR_CREATE` → `PR_APPROVE`) convert to Purchase Orders (`PO_CREATE` → `ADMIN` approval), receive partial/full deliveries via GRN (`accepted` posts immediately and updates Global WAC; `damaged`/`rejected`/`excess` enter independent verification), and match against vendor invoices via **3-Way AP Matching** (`MATCHED` vs. `VARIANCE_HOLD`).
   - **Material Issues, Returns, Adjustments & Transfers**: Issues/adjustments above store thresholds require non-self manager/Admin approval before mutating `StockBalance`; multi-item warehouse transfers track `REQUESTED → APPROVED → IN_TRANSIT → RECEIVED` with explicit transit-loss recording; every balance mutation writes an immutable `StockMovement` + `AuditLog` inside one PostgreSQL transaction.
3. **Client Performance & Caching**: Device-side TTL cache (`src/lib/device-cache.ts`) accelerates repeat dashboard/list loads and clears automatically on Sign Out; idle route prefetching and static PWA precaching (`/sw.js`) keep navigation responsive without ever caching `/api/*` or stale balances.

---

## Deployment & Neon Backup Considerations

- **Vercel Preview & Production**: See the step-by-step [Deployment Checklist](docs/DEPLOYMENT_CHECKLIST.md) for Root Directory, Node.js LTS runtime, `npx prisma generate && npm run build`, separate Neon Preview vs. Production branches, and post-deploy verification (`GET /api/health`, `/login` origin check).
- **Neon Backup / PITR**: Create a Neon branch/snapshot or logical `pg_dump -Fc` backup using `DIRECT_URL` prior to schema migrations, and verify ledger integrity post-restore via `/api/inventory/reconcile`.

---

## Progressive Web App (PWA) & Offline Architecture

StockFlow is packaged as a standalone installable PWA using Next.js App Router metadata, generated StockFlow symbol icons, `/public/manifest.webmanifest`, and a strict security-first Service Worker (`/public/sw.js`).

### PWA Architecture & Files
- **Branding & Icons**: Cropped symbol icons (`192x192`, `512x512`, `512x512` maskable safe-zone, `180x180` Apple touch icon, multi-size `favicon.ico`) and full lockup `/public/brand/stockflow-logo.png` + `/public/brand/stockflow-mark.png`.
- **Web App Manifest (`/public/manifest.webmanifest`)**: Configured with `start_url: "/dashboard"`, `scope: "/"`, `display: "standalone"`, `theme_color: "#090909"`, `background_color: "#090909"`, and `Dashboard`, `Products`, and `Search` shortcuts.
- **Service Worker (`/public/sw.js`)**: Uses versioned cache `stockflow-static-v1` to precache `/offline`, manifest, icons, and brand assets while deleting obsolete `stockflow-static-*` caches on `activate`.

### Installation Instructions & Browser Compatibility
- **Desktop Chrome / Edge & Android Chrome**: Click the **Install StockFlow** button inside the login screen, sidebar footer, or dismissible workspace banner (powered by `beforeinstallprompt`), or use the browser address bar install icon.
- **iOS / iPadOS Safari**: Because Apple Safari does not implement `beforeinstallprompt`, StockFlow detects iOS Safari and opens clear **Share → Add to Home Screen** instructions instead of rendering a broken native prompt button.
- **Firefox / Desktop Safari**: Displays an informative install compatibility guide without misleading native triggers.

### Offline Capabilities, Security Rules & SW Updates
- **Strict Non-Caching Policy**: `/api/*`, Auth.js endpoints, `_rsc` React Server Component payloads, authenticated HTML pages, and non-`GET` requests are never cached or queued offline.
- **Offline Safeguards**: Document navigation falls back cleanly to branded `/offline`, the header/banner displays `Online`, `Offline`, or `Reconnecting`, and `LoadingButton` automatically disables server-dependent mutations offline so StockFlow never fakes stock transactions or displays stale balances as live.
- **Service Worker Updates**: `/sw.js` serves with `Cache-Control: no-cache, no-store, must-revalidate`. When a new Service Worker installs, `PwaProvider` surfaces an **Update Ready / Reload** bar and activates the updated cache cleanly.
- **Testing PWA Locally & on HTTPS Preview**:
  - Local production check: run `npm run build && npm run start` on `http://localhost:3000` (localhost is treated as a secure context by Chrome/Edge DevTools → Application → Manifest / Service Workers).
  - Real device installation & Lighthouse audit: deploy the branch to Vercel HTTPS Preview and verify install prompt eligibility, standalone launch (`/dashboard`), and offline fallback behavior.

---

## Documentation Index (`README.md`, `SECURITY.md` + `docs/`)

1. [README.md](README.md) — Project overview, setup, deployment, and documentation map
2. [SECURITY.md](SECURITY.md) — Security architecture, demo gating, headers, rate limiting, and vulnerability policy
3. [PWA_IMPLEMENTATION_REPORT.md](PWA_IMPLEMENTATION_REPORT.md) — StockFlow branding, `login-05`, manifest, SW strategy, install UX, and verification
4. [STOCKFLOW_M14_5_FINAL_VERIFICATION.md](STOCKFLOW_M14_5_FINAL_VERIFICATION.md) — Multi-tenant isolation & composite constraint verification
5. [STOCKFLOW_ENVIRONMENT_SEPARATION_REPORT.md](STOCKFLOW_ENVIRONMENT_SEPARATION_REPORT.md) — Environment and Neon topology audit report
6. [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) — Academic context, Q13 scope, and evaluation summary
7. [docs/SRS.md](docs/SRS.md) — Formal Software Requirements Specification & RBAC matrix
8. [docs/REQUIREMENTS_REGISTER.md](docs/REQUIREMENTS_REGISTER.md) — Traceable functional and non-functional requirements register
9. [docs/ASSUMPTIONS_AND_DECISIONS.md](docs/ASSUMPTIONS_AND_DECISIONS.md) — Approved architectural decisions (`DEC-01`–`DEC-22`) & clarifications
10. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System architecture, concurrency, Q13 engine, exports & TQM hub
11. [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) — ER diagram, 3NF entities, indexes, and constraints
12. [docs/STAKEHOLDER_ANALYSIS.md](docs/STAKEHOLDER_ANALYSIS.md) — Multi-store role profiles, power/interest map, and module matrix
13. [docs/WORKFLOWS.md](docs/WORKFLOWS.md) — End-to-end operational, approval, transfer, 3-way AP, export & TQM workflows
14. [docs/PERFORMANCE_BENCHMARKS.md](docs/PERFORMANCE_BENCHMARKS.md) — Verified `1K`/`10K`/`25K` benchmark methodology & real Neon latency measurements
15. [docs/TQM_ANALYSIS.md](docs/TQM_ANALYSIS.md) — VOC/CTQ, HOQ, SIPOC, FMEA, Pareto/Fishbone, and PDCA analysis
16. [docs/STOCKFLOW_FINAL_QA_REPORT.md](docs/STOCKFLOW_FINAL_QA_REPORT.md) — Final QA report (`91/91` tests, `15/15` reconciliation, Preview QA)
17. [docs/STOCKFLOW_SECURITY_AUDIT.md](docs/STOCKFLOW_SECURITY_AUDIT.md) — Security & multi-tenant isolation audit
18. [docs/STOCKFLOW_DEPLOYMENT_READINESS.md](docs/STOCKFLOW_DEPLOYMENT_READINESS.md) — Deployment & release readiness checklist
19. [docs/STOCKFLOW_FINAL_USER_GUIDE.md](docs/STOCKFLOW_FINAL_USER_GUIDE.md) — Final user & operations guide (`M0–M14.5`, `M5`, `M10`, `Q13`)
20. [docs/USER_MANUAL.md](docs/USER_MANUAL.md) — Role-by-role operational user manual
21. [docs/TEST_PLAN.md](docs/TEST_PLAN.md) — Automated and browser verification test matrix
22. [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md) — Vercel Preview/Production & Neon backup/PITR runbook
23. [docs/CHANGELOG.md](docs/CHANGELOG.md) — Versioned milestone changelog (`[0.1.0]`–`[0.7.0]`)
