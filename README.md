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
| **M5** | Q13 advanced search & sorting, `Ctrl+K` quick search, `EXPLAIN ANALYZE` telemetry, isolated `1K`/`10K`/`25K` benchmarks, `PROPOSED` presets, consistent loading UX | Complete |
| **M6** | Live Dashboard Recharts analytics, 6 operational reports + CSV/XLSX/PDF exports, In-App TQM Hub | Complete |
| **M7** | Auth.js host/redirect fix, route loading progress & responsive fixes, deployment checklist, final docs & regression gates | Complete (Local) |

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
│   │   ├── (auth)/login/          # Login UI with academic quick-fill demo accounts panel
│   │   ├── (dashboard)/           # Protected pages + per-route loading.tsx skeletons
│   │   └── api/                   # REST endpoints with requireAuth() RBAC & Zod validation
│   ├── components/                # AppShell, NavigationProgress, QuickSearch & workspaces
│   ├── lib/                       # Auth, RBAC, rate limiter, export sanitizer, EXPLAIN AST parser
│   └── server/                    # Atomic stock engine, procurement, transfers, search, benchmarks, analytics, reports, TQM
└── tests/                         # Unit & live Neon PostgreSQL integration test suites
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
   npm run test:unit         # 6 unit suites (28 tests, no DB required)
   npm run test:integration  # 6 PostgreSQL integration suites (30 tests, requires seeded DB)
   npm run test              # Full suite (12 files, 58 tests)
   npm run build
   npm run dev
   ```

> **Idempotency Retry Behavior (`HTTP 409 Conflict`):** Mutating endpoints (`POST /api/inventory/issues`, `returns`, `adjustments`, `purchases/*`, `receiving/grn`, `warehouses/transfers/*`) enforce `@unique idempotencyKey` and return **`HTTP 409 Conflict`** (`DuplicateIdempotencyError`) on duplicate key submissions rather than replaying a `200`/`201` response, guaranteeing zero duplicate stock deductions or ledger movements.

---

## Academic Demo Roles (`/login`)

StockFlow provisions four independent PostgreSQL-backed user roles. When `ENABLE_DEMO_PANEL="true"` is explicitly enabled on local or Preview environments (never in Production), safe demonstration-only credentials appear on `/login` with one-click quick-fill buttons:

| Role | Account Email | Primary Operational Responsibilities |
| :--- | :--- | :--- |
| **Admin** (`ADMIN`) | `admin@stockflow.demo` | Users, RBAC, thresholds, PO approvals, high-impact adjustments, reports/TQM/audit |
| **Inventory Manager** (`INVENTORY_MANAGER`) | `inventory@stockflow.demo` | Catalog, normal adjustments, large issues, GRN discrepancy verify, transfers, TQM write |
| **Purchase Manager** (`PURCHASE_MANAGER`) | `purchase@stockflow.demo` | Suppliers, PR approvals, PO preparation, reports exports |
| **Storekeeper** (`STOREKEEPER`) | `storekeeper@stockflow.demo` | Physical GRNs, issues/returns, adjustment requests, transfer dispatch/receipt, view-only reports (`403` export) |

---

## Deployment & Neon Backup Considerations

- **Vercel Preview & Production**: See the step-by-step [Deployment Checklist](docs/DEPLOYMENT_CHECKLIST.md) for Root Directory, Node.js LTS runtime, `npx prisma generate && npm run build`, separate Neon Preview vs. Production branches, and post-deploy verification (`GET /api/health`, `/login` origin check).
- **Neon Backup / PITR**: Create a Neon branch/snapshot or logical `pg_dump -Fc` backup using `DIRECT_URL` prior to schema migrations, and verify ledger integrity post-restore via `/api/inventory/reconcile`.

---

## Documentation Index (`README.md`, `SECURITY.md` + `14` files in `docs/`)

1. [README.md](README.md) — Project overview, setup, deployment, and documentation map
2. [SECURITY.md](SECURITY.md) — Security architecture, demo gating, headers, rate limiting, and vulnerability policy
2. [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) — Academic context, Q13 scope, and evaluation summary
3. [docs/SRS.md](docs/SRS.md) — Formal Software Requirements Specification & RBAC matrix
4. [docs/REQUIREMENTS_REGISTER.md](docs/REQUIREMENTS_REGISTER.md) — Traceable functional and non-functional requirements register
5. [docs/ASSUMPTIONS_AND_DECISIONS.md](docs/ASSUMPTIONS_AND_DECISIONS.md) — Approved architectural decisions (`DEC-01`–`DEC-22`) & external clarifications (`EXT-01`)
6. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System architecture, concurrency, Q13 engine, exports & TQM hub
7. [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) — ER diagram, 3NF entities, indexes, and constraints
8. [docs/STAKEHOLDER_ANALYSIS.md](docs/STAKEHOLDER_ANALYSIS.md) — Role profiles, power/interest map, and module matrix
9. [docs/WORKFLOWS.md](docs/WORKFLOWS.md) — End-to-end operational, approval, transfer, export & TQM workflows
10. [docs/PERFORMANCE_BENCHMARKS.md](docs/PERFORMANCE_BENCHMARKS.md) — Verified `1K`/`10K`/`25K` benchmark methodology & real Neon latency measurements
11. [docs/TQM_ANALYSIS.md](docs/TQM_ANALYSIS.md) — VOC/CTQ, HOQ, SIPOC, FMEA, Pareto/Fishbone, and PDCA analysis
12. [docs/USER_MANUAL.md](docs/USER_MANUAL.md) — Role-by-role operational user manual
13. [docs/TEST_PLAN.md](docs/TEST_PLAN.md) — Automated and browser verification test matrix
14. [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md) — Vercel Preview/Production & Neon backup/PITR runbook
15. [docs/CHANGELOG.md](docs/CHANGELOG.md) — Versioned milestone changelog (`[0.1.0]`–`[0.7.0]`)
