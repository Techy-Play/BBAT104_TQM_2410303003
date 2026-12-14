# StockFlow — Environment Separation Report

**Project:** StockFlow – Intelligent Inventory & Operations Management System  
**Repository:** `Techy-Play/BBAT104_TQM_2410303003`  
**Vercel Project:** `bbat-104-tqm-2410303003` (`prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5`)  
**Current Branch:** `feat/engineering-upgrade` (`main` and `develop` untouched)  
**Report Date:** 2026-12-14  

---

## 1. Previous Environment Configuration

Inspection of Vercel project `prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5` (`filter_project_envs`) and local `.env` revealed the following shared configuration:

| Variable | Vercel Env ID | Current Vercel Targets | Risk / Finding |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | `aEWLKlszCwYwE8ye` | `production`, `preview`, `development` | **Shared** across all 3 environments |
| `DIRECT_URL` | `CtyJdLrDe9bukLzn` | `production`, `preview`, `development` | **Shared** across all 3 environments |
| `AUTH_SECRET` | `7sd7SV1JLWKfzYxr` | `production`, `preview`, `development` | **Shared** JWT signing secret across all 3 environments |
| `AUTH_URL` | `jbnCGgGWiUoXq2i3` | `production`, `preview`, `development` | Shared override (conflicts with dynamic Preview hosts) |
| `NEXTAUTH_URL` | `Y6SsJvyiEoIVxWjE` | `production`, `preview`, `development` | Shared override (conflicts with dynamic Preview hosts) |
| `NODE_ENV` | `aBil0raNWRl5EQBL` | `production`, `preview` | Manual override present |
| `ENABLE_DEMO_PANEL` | *(unset)* | — | Relies on code-level `VERCEL_ENV === "production"` guard |

Vercel installed integrations (`list_integration_configurations`) returned only `entri-connect` (`icfg_EcYRGvOWcrG1DNcc7Hx4I3mB`); no Neon Marketplace integration or `neonctl` CLI is configured in this workspace.

---

## 2. Final Environment Separation Status

Strict database separation between Production, Preview, and Development **could not be completed autonomously** because only one Neon database endpoint exists in the accessible configuration, and no Neon CLI (`neonctl`), Neon API key, or Neon Vercel integration is available to provision or retrieve separate Neon branch connection strings.

| Environment | Intended Target | Current Target | Status |
| :--- | :--- | :--- | :--- |
| **Preview** | Dedicated Preview Neon branch | `ep-steep-breeze-bixlvt5j` (`neondb`) | Active / Preserved |
| **Development** | Dedicated Development Neon branch/DB | `ep-steep-breeze-bixlvt5j` (`neondb`) | **Shared with Preview/Prod** |
| **Production** | Dedicated Production Neon branch/DB | `ep-steep-breeze-bixlvt5j` (`neondb`) | **BLOCKED — needs separate Neon branch** |

---

## 3. Database Identity Verification (Read-Only)

Verified against the currently configured Neon endpoint via read-only SQL (`SELECT current_database(), current_schema(), version()`, `_prisma_migrations` count) and `URL` hostname inspection (no credentials or connection strings exposed):

- **Database Host:** `ep-steep-breeze-bixlvt5j.c-5.ap-southeast-1.aws.neon.tech` (pooled host: `ep-steep-breeze-bixlvt5j-pooler.c-5.ap-southeast-1.aws.neon.tech`)
- **Database / Schema:** `neondb` / `public`
- **Engine:** `PostgreSQL 18.7`
- **Applied Migrations:** `10` completed non-destructive migrations (`20261214200000_m5_supplier_invoices_3way_ap` latest)
- **Migration Status:** `npx prisma migrate status` reports database schema is up to date; zero destructive operations.

---

## 4. Authentication Secret & Demo-Mode Verification

- **Demo-Mode Protection:** Verified in `src/lib/demo-accounts.ts` (`shouldRenderDemoPanel()` and `isDemoPanelEnabled()`) and `src/app/(auth)/login/page.tsx`:
  - Both functions explicitly return `false` whenever `process.env.VERCEL_ENV === "production"`, preventing demo account exposure on Vercel Production deployments regardless of other flags.
- **Auth Secret & URLs:**
  - `AUTH_SECRET` (`7sd7SV1JLWKfzYxr`) is currently shared across all Vercel environments and must be split so Production uses a newly generated, dedicated 32-byte secret.
  - `AUTH_URL` and `NEXTAUTH_URL` should be removed (or restricted strictly to Production) because `src/lib/auth.config.ts` uses `trustHost: true`.

---

## 5. Tests & Checks Performed

- Read-only Vercel infrastructure inspection (`get_project`, `filter_project_envs`, `list_integration_configurations`) — **PASS**.
- Local `.env` host/flag inspection (without printing secret values) — **PASS**.
- Read-only Neon database identity and `_prisma_migrations` verification (`10` migrations, `PostgreSQL 18.7`) — **PASS**.
- Source inspection of `src/lib/demo-accounts.ts` and `src/app/(auth)/login/page.tsx` — **PASS**.
- Live Preview (`dpl_72QVr7RXVJuBUX2WtB3H6n9rgbKL`) remains `READY`; `main` and `develop` remain untouched.

---

## 6. Remaining Blockers & Required Actions

To unblock Production approval:

1. **Create Neon Branches:** In Neon Console, create a dedicated **Production** branch (and a separate **Development** branch if local development should be isolated from Preview).
2. **Scope Vercel Environment Variables (`prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5`):**
   - Scope `aEWLKlszCwYwE8ye` (`DATABASE_URL`) and `CtyJdLrDe9bukLzn` (`DIRECT_URL`) strictly to `preview` (and `development` if shared locally, or split `development` separately).
   - Add dedicated **Production-only** `DATABASE_URL` and `DIRECT_URL` pointing to the new Production Neon branch.
   - Add a unique **Production-only** `AUTH_SECRET` (`openssl rand -base64 32`) and set `ENABLE_DEMO_PANEL="false"` on Production.
   - Remove or Production-scope `AUTH_URL` / `NEXTAUTH_URL`.
3. **Verify & Migrate Production DB:** Run `npx prisma migrate deploy` against the dedicated Production Neon branch, verify read-only DB identity separation across all 3 environments, and re-verify Preview.

---

## 7. Final Verdict

**`BLOCKED`** — Production promotion cannot proceed until separate Neon database connection strings are provisioned and configured in Vercel for Production vs. Preview/Development.
