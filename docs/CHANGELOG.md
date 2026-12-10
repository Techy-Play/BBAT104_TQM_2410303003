# Changelog — StockFlow

All notable milestones and verified changes are documented in this file.

## [0.2.0] — Milestone 2: Foundation, Prisma Schema, Auth.js & RBAC (2026-12-10)
### Added
- Next.js App Router + TypeScript (`strict: true`) + Tailwind CSS v4 + ESLint + Vitest foundation.
- Full 31-model Prisma schema (`prisma/schema.prisma`) and Neon PostgreSQL initial migration (`20261210123617_init`) including `pg_trgm` extension, `GIN` trigram indexes, and DB `CHECK` constraints.
- Auth.js (NextAuth v5) Credentials + JWT authentication with `bcryptjs`, `tokenVersion` session revocation safeguards, sliding-window rate limiting, and `AuditLog(AUTH_DENIED)` logging.
- Server-side RBAC matrix (`src/lib/rbac.ts`) and `assertNotSelfApproval()` guard.
- Idempotent seed script (`prisma/seed.ts`) creating 4 independent demo accounts (`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, `STOREKEEPER`), global `SystemSetting` (`INR ₹`, 25 units, ₹10,000), 3 warehouses + bin locations, 5 categories, 3 suppliers, and baseline FMEA items.
- Enterprise workspace shell (`light` default + optional `dark` theme, collapsible sidebar, toast system), `/login` page with clearly labeled academic dummy credentials, `/` workspace overview, and `/admin` RBAC & settings console.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) and 13 automated unit + Neon DB integration tests (`tests/`).

## [0.1.0] — Milestone 1: Discovery, Architecture & Database Design (2026-12-10)
### Added
- Initialized Git repository on `main` and `develop` connected via SSH to `Techy-Play/BBAT104_TQM_2410303003`.
- Consolidated `REQUIREMENTS_REGISTER.md`, `ASSUMPTIONS_AND_DECISIONS.md` (`DEC-01`–`DEC-20`), `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, and `WORKFLOWS.md`.
