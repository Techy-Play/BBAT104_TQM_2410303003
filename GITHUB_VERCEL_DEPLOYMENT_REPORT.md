# GitHub Push & Vercel Preview Deployment Report — StockFlow

**Project:** StockFlow – Intelligent Inventory & Operations Management System  
**Course:** BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Roll Number:** `2410303003` | **Quality Goal:** `Q13 – Faster Search & Retrieval`

---

## 1. Repository & Release Identifiers

| Item | Value |
| :--- | :--- |
| **GitHub Repository** | `https://github.com/Techy-Play/BBAT104_TQM_2410303003` |
| **Git Remote (`origin`)** | `git@github.com:Techy-Play/BBAT104_TQM_2410303003.git` |
| **Pushed Branch** | `feat/ui-modernization` (upstream `origin/feat/ui-modernization`) |
| **Deployed Commit SHA** | `703535ab946080e072f75d3033ba31b9eacd6b8e` (`703535a`) |
| **`develop` Branch** | `e9a465299a15aeff0f5ce9deafdeed4d75af8897` (**Unchanged**) |
| **`main` Branch (Production)** | Local: `4f6902960202462687f241aae6678d3c677342d4`, Remote `origin/main`: `627b2fdc4262d21717abf44c06e82c9db614bc0a` (**Unchanged / Untouched**) |
| **Vercel Project** | `bbat-104-tqm-2410303003` (`prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5`) |
| **Vercel Preview Alias URL** | `https://bbat-104-tqm-2410303003-git-feat-ui-d4e787-techy-plays-projects.vercel.app` |
| **Vercel Deployment URL** | `https://bbat-104-tqm-2410303003-m4oo2zvsi-techy-plays-projects.vercel.app` |
| **Deployment ID / Target** | `dpl_9QPqFW6626C7TLYpJYVPBEGNErQt` / **Preview** (`target: null`, region `iad1`, state `READY`) |

---

## 2. Git & Secret Audit Results

- `git status` prior to push showed a clean working tree on `feat/ui-modernization` with **19 commits** ahead of `e9a4652`.
- `git ls-files` confirmed zero tracked `.env`, `.env.local`, `.pem`, `.key`, `.pfx`, or credential files (only safe `.env.example` template is committed).
- Pushed strictly `feat/ui-modernization` (`git push -u origin feat/ui-modernization`) with zero force-pushing, rebasing, branch merging, or `main`/`develop` modifications.

---

## 3. Pre-Deploy Local Verification Results

| Check | Command | Result |
| :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | **PASS** (0 errors) |
| ESLint | `npm run lint` | **PASS** (0 warnings, 0 errors) |
| Unit Tests | `npm run test:unit` | **PASS** (`34/34` tests across `7/7` files, `0` skipped) |
| Integration Tests | `npm run test:integration` | **PASS** (`30/30` tests across `6/6` files against Neon PostgreSQL, `0` skipped) |
| Production Build | `npm run build` | **PASS** (`prisma generate` + `next build`, `29/29` routes/static pages compiled) |

---

## 4. Vercel Preview Environment Variables & Build Inspection

Inspected `filter_project_envs` (`decrypt: "false"` so no secrets were decrypted or exposed) on `bbat-104-tqm-2410303003`:
- **`DATABASE_URL`** — Present (`target: ["production", "preview", "development"]`, encrypted secret)
- **`DIRECT_URL`** — Present (`target: ["production", "preview", "development"]`, encrypted secret)
- **`AUTH_SECRET`** — Present (`target: ["production", "preview", "development"]`, encrypted secret)
- **`AUTH_URL`** / **`NEXTAUTH_URL`** — Present across targets (`preview`, `production`, `development`); live tests verified redirects preserve the active Preview origin with zero `localhost:3000` leakage
- **`NODE_ENV`** — Present (`["production", "preview"]`)
- **Upstash Redis (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`)** — Not set; StockFlow uses its built-in in-memory sliding-window rate-limiter fallback as designed in `src/lib/rate-limit.ts`
- **Database Isolation Note:** Because decrypted `DATABASE_URL` values were intentionally not read or printed for security, physical separation between the Vercel `preview` vs. `production` Neon branches was **not inspected directly**, though project env targets include `preview` and `/api/health` returned connected status cleanly.
- **Vercel Build (`bld_5weu289z2`):** Cloned `Techy-Play/BBAT104_TQM_2410303003` (`feat/ui-modernization`, `703535a`), built cleanly in `iad1`, and promoted to **READY** as a **Preview** deployment (`target: null`).

---

## 5. Live Vercel Preview End-to-End QA Results

Tested against **`https://bbat-104-tqm-2410303003-git-feat-ui-d4e787-techy-plays-projects.vercel.app`**:

### A. Health, Origin Redirects & Login UI (`login-05`)
| Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| Unauthenticated `/` Redirect | **PASS** | Redirected to `.../login?callbackUrl=%2F` on Preview origin (`0` `localhost:3000` redirects) |
| `GET /api/health` | **PASS** | `HTTP 200` with `{"status":"ok","database":"connected",...}` |
| `/login` UI & Demo Credentials | **PASS** | `login-05` layout rendered StockFlow mark, `"Welcome to StockFlow"`, `"App Install Instructions"`, and 4-role `Multi-User Demo Accounts (4 Roles)` table with quick-fill buttons |

### B. All 4 Roles & Server-Side RBAC
| Role | Sign-In & Sign-Out | Navigation & RBAC | Result |
| :--- | :--- | :--- | :--- |
| **Admin** (`admin@stockflow.demo`) | Preserves Preview origin on login & sign-out | Sees `Administration`, accesses `/admin` (`HTTP 200`) and `/reports` exports | **PASS** |
| **Inventory Manager** (`inventory@stockflow.demo`) | Preserves Preview origin | `Administration` link hidden; direct `/admin` renders `403 — Administrator Access Required` | **PASS** |
| **Purchase Manager** (`purchase@stockflow.demo`) | Preserves Preview origin | `Administration` link hidden; direct `/admin` renders `403 — Administrator Access Required` | **PASS** |
| **Storekeeper** (`storekeeper@stockflow.demo`) | Preserves Preview origin | `Administration` link hidden; direct `/admin` shows `403`; `/reports` shows `STOREKEEPER: View-Only` with `0` export buttons | **PASS** |

### C. Operational Modules, Q13 Search & TQM Hub (Authenticated)
| Route / Module | Result | Observed Evidence |
| :--- | :--- | :--- |
| `/` Dashboard | **PASS** | Monochrome UI, `Online` badge, `14` Active Products, `₹2,26,965` valuation, charts rendered |
| `/products` (Q13 Search & Catalog) | **PASS** | Category filter (`14` → `2`), Sort toggle (`ASC ↑`), search `CN-CLN-500` (`1` matching), Ledger Inspector (`55 PCS`, `₹245 WAC`), `Ctrl+K` quick search telemetry (`DB 876.65ms`) |
| `/suppliers`, `/purchases`, `/receiving` | **PASS** | All returned `HTTP 200` with clean rendering |
| `/inventory` | **PASS** | All tabs (`Material Issues`, `Material Returns`, `Adjustments & Write-Offs`, `Reconciliation`) verified |
| `/warehouses` | **PASS** | `HTTP 200` (`Warehouses & Inter-Warehouse Transfers`) |
| `/benchmarks` | **PASS** | `HTTP 200` (`Q13 Performance Benchmarking Lab`) |
| `/reports` | **PASS** | `HTTP 200` (`Operational Reports & Exports`, `CSV`/`XLSX`/`PDF` actions for Admin) |
| `/tqm` (TQM Quality Hub) | **PASS** | All tabs (`House of Quality & KPIs`, `FMEA & RPN (4)`, `Checksheet, Pareto & Fishbone (0)`, `PDCA Cycles (0)`) rendered cleanly |
| `/admin` | **PASS** | `HTTP 200` (`Administration, RBAC & Governance Settings`) |

### D. PWA Endpoints & Service Worker on Preview
| Endpoint / Check | Result | Notes |
| :--- | :--- | :--- |
| `/manifest.webmanifest` | **PASS** | `HTTP 200`, valid JSON (`start_url: "/dashboard"`, `display: "standalone"`) |
| `/sw.js` | **PASS** | `HTTP 200` |
| `/offline` | **PASS** | `HTTP 200`, renders branded offline fallback |
| Icons (`/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `/favicon.ico`, `/brand/stockflow-mark.png`) | **PASS** | All returned `HTTP 200` |
| Runtime `navigator.serviceWorker` API check | **NOT TESTED** | `page.evaluate` is disabled inside the browser sandbox (passive SW request check did not trigger on initial `/login` trace; interactive DevTools Application check pending) |

### E. Console & Security Header Observations
- **0 application runtime errors** and **0 React hydration warnings** across all tested routes.
- Every route logged 1 expected strict-CSP block against Vercel's injected feedback toolbar script (`https://vercel.live/_next-live/feedback/feedback.js`), confirming `script-src 'self' 'unsafe-inline'` enforcement in `src/lib/security-headers.ts`.
