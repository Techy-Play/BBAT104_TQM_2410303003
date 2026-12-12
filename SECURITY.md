# Security Policy — StockFlow

**Project**: StockFlow – Intelligent Inventory & Operations Management System  
**Repository**: `Techy-Play/BBAT104_TQM_2410303003`  
**Last Updated**: 2026-12-11

---

## 1. Security Architecture Summary

| Layer | Implemented Safeguard | Reference |
| :--- | :--- | :--- |
| **Authentication** | Auth.js v5 Credentials + signed JWT (`8h` `maxAge`), `bcryptjs` password hashes (`cost=10`), `trustHost: true` | [src/lib/auth.ts](src/lib/auth.ts), [src/lib/auth.config.ts](src/lib/auth.config.ts) |
| **Session Revocation** | Every protected page/API request calls `requireAuth()` and checks live PostgreSQL `isActive` and `tokenVersion` | [src/lib/auth.ts](src/lib/auth.ts) |
| **RBAC & Dual Control** | Server-side `PERMISSIONS` matrix across 4 roles, `assertNotSelfApproval()`, `STOREKEEPER` blocked from exports (`HTTP 403` + `AuditLog(AUTH_DENIED)`) | [src/lib/rbac.ts](src/lib/rbac.ts), [src/app/api/reports/route.ts](src/app/api/reports/route.ts) |
| **Demo Credential Protection** | `/login` demo panel is gated by `isDemoPanelEnabled()` (`ENABLE_DEMO_PANEL="true"` AND `VERCEL_ENV !== "production"`). Plain-text demo passwords are never sent to the client bundle in Production | [src/lib/demo-accounts.ts](src/lib/demo-accounts.ts), [src/app/(auth)/login/page.tsx](src/app/(auth)/login/page.tsx) |
| **HTTP Security Headers** | `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'none'`, no `'unsafe-eval'` in production) | [src/lib/security-headers.ts](src/lib/security-headers.ts), [next.config.ts](next.config.ts) |
| **Rate Limiting** | Distributed Upstash Redis REST sliding/fixed-window limiter when `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` are set, with resilient per-instance memory fallback on login, report exports, and benchmark endpoints | [src/lib/rate-limit.ts](src/lib/rate-limit.ts) |
| **Database & Stock Ledger** | Parameterized Prisma / PostgreSQL queries, atomic `runStockTransaction()` with `FOR UPDATE` row locking, `CHECK` constraints (`quantityOnHand >= 0`), and OWASP spreadsheet formula sanitization on CSV/XLSX exports | [src/server/stock-engine.ts](src/server/stock-engine.ts), [src/lib/export-utils.ts](src/lib/export-utils.ts) |

---

## 2. Environment Separation & Secret Handling

- **Never commit `.env` files, credentials, or tokens.** `.env*` files remain excluded in `.gitignore`.
- **Preview vs. Production:**
  - `DATABASE_URL`, `DIRECT_URL`, and `AUTH_SECRET` must target separate Neon database branches (`Preview` vs. `Production`) with distinct random `AUTH_SECRET` values.
  - Leave `AUTH_URL` and `NEXTAUTH_URL` **unset** in both Preview and Production so `trustHost: true` resolves the active HTTPS origin cleanly.
  - Set `ENABLE_DEMO_PANEL="true"` **only** on Preview (and optionally local development). Do **not** set it in Production (`VERCEL_ENV === "production"` hard-disables the demo panel).
- **Duplicate Idempotency Semantics (`HTTP 409`):**
  - Stock and procurement mutation routes require unique `idempotencyKey` tokens. Duplicate submissions are rejected atomically with **`HTTP 409 Conflict`** (`DuplicateIdempotencyError`) rather than replaying a `200`/`201` response, guaranteeing zero double-deduction or duplicate ledger movements.
- **Public Health Endpoint (`/api/health`):**
  - Returns only `{ status, database, timestamp }` (`200`) or `{ status: "error", database: "unavailable" }` (`503`) with zero credentials, hostnames, or internal stack traces.

---

## 3. Runtime & Vulnerability Reporting

- **Node.js Runtime Policy:** Target **Node.js `22.x` LTS** across local development, GitHub Actions CI (`.github/workflows/ci.yml`), and Vercel Project Settings → Build and Deployment.
- **Reporting a Security Issue:** Report suspected vulnerabilities privately to the repository maintainers (`Techy-Play/BBAT104_TQM_2410303003`) without opening public issues containing exploit payloads or credentials.
