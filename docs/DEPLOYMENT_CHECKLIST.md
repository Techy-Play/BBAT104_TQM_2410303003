# Production & Preview Deployment Checklist — StockFlow

**Project**: StockFlow – Intelligent Inventory & Operations Management System  
**Platform**: Next.js 15 App Router (Vercel) + Neon PostgreSQL (Prisma ORM)

---

## 1. Repository, Branching & Vercel Project Setup
- [ ] **GitHub Repository**: `Techy-Play/BBAT104_TQM_2410303003` connected to the single existing Vercel project (never create duplicate projects).
- [ ] **Branch Mapping**:
  - `main` → **Production Branch** (only merge tested releases with explicit user approval).
  - `develop` → **Preview Branch** (isolated Preview deployments connected to the separate Neon Preview database branch).
- [ ] **Root Directory**: Configured to the repository root (`Project` if nested, or `.` if `Project/` is the repository root — currently `c:\Users\Lokesh\Desktop\TQM\Project` IS the Git root containing `package.json`).
- [ ] **Node.js Runtime**: Set to **22.x LTS** (matches `.github/workflows/ci.yml` and `@types/node` `^22.14.0`).
- [ ] **Install & Build Commands**:
  - Install Command: `npm install`
  - Build Command: `npx prisma generate && npm run build` (ensures Prisma Client matches `schema.prisma` before `next build`).

---

## 2. Environment Variables (Preview vs. Production)

> [!CAUTION]
> Never copy `.env` secrets into Git commits, PR descriptions, or documentation. Configure variables separately in Vercel Project Settings -> Environment Variables scoped per **Preview** vs. **Production**.

| Variable Name | Preview Scope (`develop`) | Production Scope (`main`) | Purpose & Safety Notes |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Neon **Preview branch** pooled (`-pooler`) URL (`?sslmode=require`) | Neon **Production branch** pooled (`-pooler`) URL (`?sslmode=require`) | Keeps Preview/test traffic physically isolated from Production balances. |
| `DIRECT_URL` | Neon **Preview branch** direct URL | Neon **Production branch** direct URL | Required by Prisma CLI for schema migrations cleanly bypassing PgBouncer. |
| `AUTH_SECRET` | Unique random 32+ byte base64 string | Distinct unique random 32+ byte base64 string | Signs Auth.js JWT tokens (`openssl rand -base64 32`). |
| `AUTH_URL` / `NEXTAUTH_URL` | **Leave UNSET** | **Leave UNSET** (or match exact custom HTTPS domain if required) | `src/lib/auth.config.ts` sets `trustHost: true`. Leaving `AUTH_URL` unset allows Vercel Preview URLs and custom localhost ports to resolve dynamically without `localhost:3000` redirects. |
| `ENABLE_DEMO_PANEL` | `"true"` *(optional for academic Preview demos)* | **`"false"` or UNSET** | Gates `/login` dummy credential display; additionally hard-disabled whenever `VERCEL_ENV === "production"`. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional *(memory fallback works)* | Recommended *(free/usage-based Upstash Redis)* | Enables cross-instance distributed rate limiting on login, report exports, and benchmark endpoints. |

---

## 3. Database Migration, Extensions & Seeding Procedure

Run strictly against the intended Neon branch (`DIRECT_URL` / `DATABASE_URL`):
1. Verify migration status without modifying schema:
   ```bash
   npx prisma migrate status
   ```
2. Apply pending migrations idempotently (includes PostgreSQL `pg_trgm` extension, `GIN` trigram indexes, `CHECK` constraints):
   ```bash
   npx prisma migrate deploy
   ```
3. Seed baseline governance settings, 4 academic demo accounts, warehouses, categories, suppliers, 12 products, and 4 FMEA items (idempotent):
   ```bash
   npm run prisma:seed
   ```
4. *(For academic Q13 benchmarking demos)* Populate isolated `1K` / `10K` / `25K` benchmark tables and run PostgreSQL `ANALYZE`:
   ```bash
   npm run prisma:seed:benchmarks
   ```

---

## 4. Database Backup & Point-in-Time Recovery (PITR)

1. **Neon Branching & PITR**:
   - Neon retains continuous WAL history (`restore` / `branch from timestamp`) allowing non-destructive branch creation from any timestamp before a migration or bulk operation.
   - Before any Production migration, create a Neon snapshot/branch (`pg_dump` or Neon instant branch) against `DIRECT_URL`.
2. **Logical Backup (`pg_dump`)**:
   - Export compressed logical backups using `DIRECT_URL` (`pg_dump -Fc --no-owner -d "$DIRECT_URL" -f stockflow_backup.dump`).
   - Verify restoration into a disposable Neon branch before relying on a backup.
3. **Stock Ledger Recovery Check**:
   - After any restore or migration, call `/api/inventory/reconcile` (`ADMIN` or `INVENTORY_MANAGER`) to verify `discrepancyCount === 0` (`SUM(StockMovement.quantityDelta) == StockBalance.quantityOnHand`).

---

## 5. Post-Deployment Verification Checks

- [ ] `GET https://<deployed-url>/api/health` returns HTTP `200` with `{ status: "ok", database: "connected" }`.
- [ ] Unauthenticated visit to `/` redirects to `https://<deployed-url>/login?callbackUrl=%2F` (**not** `localhost:3000`).
- [ ] Credentials login as `admin@stockflow.demo` sets secure `HttpOnly` session cookie and redirects to `https://<deployed-url>/`.
- [ ] Clicking **Sign Out** redirects cleanly to `https://<deployed-url>/login`.
- [ ] `/api/reports?type=stock&format=csv` succeeds for Manager/Admin (`200`) and returns `403` for `STOREKEEPER`.
- [ ] Zero browser console/hydration errors on `/`, `/products`, `/benchmarks`, `/reports`, `/tqm`.
