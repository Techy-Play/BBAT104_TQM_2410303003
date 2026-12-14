# StockFlow — Deployment & Release Readiness Report

**Repository:** `Techy-Play/BBAT104_TQM_2410303003`  
**Release Candidate Branch:** `feat/engineering-upgrade` (`27212f2f80daf11276ff1c46de80db6600a185ea`)  
**Production Branch (`main`):** `b976a6a416bc0d21d255df4cc12bb6b7d4145e77` *(unchanged)*  
**Develop Branch (`develop`):** `f4918ebb79c2676442d9aa26a77e9881810e693b` *(unchanged)*  

---

## 1. Current Environment & Database Topology

| Component | Current State | Verification |
| :--- | :--- | :--- |
| GitHub Actions CI | `.github/workflows/ci.yml` runs on `main`, `develop`, `feat/engineering-upgrade` with PostgreSQL 16 service | **PASS** (`CI #18`, `CI #19`) |
| Vercel Project | `prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5` (`bbat-104-tqm-2410303003`) | Preview `READY` (`dpl_72cgT3uUouX18PfVY4gWyRG2wVTS`) |
| Neon Migrations | 10 non-destructive migrations (`20261214200000_m5_supplier_invoices_3way_ap` latest) | `prisma migrate status`: Up to date |
| Stock Reconciliation | `runStockReconciliation()` across active stores | `15/15` pairs, `0` discrepancies |

---

## 2. Critical Production Finding — Shared Vercel Database Environment Variables

During Vercel project inspection (`filter_project_envs` on `prj_a7eSN7bAET0YgmLQMPmZ4CasnfF5`), both `DATABASE_URL` and `DIRECT_URL` were observed targeting `["production", "preview", "development"]` with the same Neon connection entry (`ep-steep-breeze-bixlvt5j.c-5.ap-southeast-1.aws.neon.tech`).

### Required Action Before Promoting to Production
1. Create or designate a **dedicated Production Neon branch/database** separate from the Preview/Development Neon branch.
2. Update Vercel Environment Variables so **Production** `DATABASE_URL` and `DIRECT_URL` point **only** to the Production Neon branch, while **Preview** and **Development** point to the Preview Neon branch.
3. Ensure `AUTH_SECRET` in Production is unique and not shared with Preview, and `ENABLE_DEMO_PANEL` is unset or `"false"` in Production.
4. Run `npx prisma migrate deploy` against the Production Neon branch **only after** verifying backups and explicit release approval.

---

## 3. Release Readiness Verdict

- **Preview / Academic QA Status:** **READY** — All 91 automated tests pass, PostgreSQL 16 CI is green, and live Preview UI + M5 + M10 + multi-tenant isolation are verified.
- **Production Promotion Status:** **BLOCKED ON ENVIRONMENT SEPARATION** — Do not merge `feat/engineering-upgrade` into `main` or promote to Production until Vercel `DATABASE_URL` / `DIRECT_URL` are separated between Preview and Production Neon branches.
