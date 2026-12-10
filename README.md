# StockFlow — Intelligent Inventory & Operations Management System

**Course**: BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Student Roll Number**: `2410303003` (Lokesh Paneru, CSE Sec C)  
**Assigned Quality Goal**: `Q13 – Faster Search & Retrieval`  
**Repository**: `https://github.com/Techy-Play/BBAT104_TQM_2410303003`

---

## Current Milestone Status
- **Milestone 1**: Requirements discovery, architecture, database schema, RBAC matrix, and workflow specifications — **Complete** (`docs/`).
- **Milestone 2**: Next.js App Router foundation, Prisma schema + Neon PostgreSQL migrations, Auth.js JWT + `tokenVersion` revocation, server-side RBAC, 4 demo accounts, and Admin Console — **In Progress**.

## Technology Stack
- **Frontend**: Next.js App Router, React 19, TypeScript (`strict: true`), Tailwind CSS, Lucide Icons, Recharts
- **Backend & Validation**: Next.js Route Handlers & Server Components, Auth.js (NextAuth v5 Credentials + JWT), Zod
- **Database**: Neon PostgreSQL + Prisma ORM (`BTREE` + `pg_trgm` GIN indexing)
- **Testing & CI**: Vitest, ESLint, `tsc --noEmit`, GitHub Actions

## Local Setup
1. Copy `.env.example` to `.env` and set your Neon `DATABASE_URL`, `DIRECT_URL`, and `AUTH_SECRET` (never commit `.env`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client, run migrations, and seed baseline data:
   ```bash
   npx prisma generate
   npx prisma migrate dev
   npm run prisma:seed
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```

## Academic Demo Accounts (Demonstration-Only Dummy Credentials)
> **Note**: These credentials are for academic evaluation and live demonstration only. Never use them in production.

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@stockflow.demo` | `AdminDemo@2026` |
| **Inventory Manager** | `inventory@stockflow.demo` | `InventoryDemo@2026` |
| **Purchase Manager** | `purchase@stockflow.demo` | `PurchaseDemo@2026` |
| **Storekeeper** | `storekeeper@stockflow.demo` | `StoreDemo@2026` |

## Documentation Index
- [Requirements Register](docs/REQUIREMENTS_REGISTER.md)
- [Assumptions & Decisions](docs/ASSUMPTIONS_AND_DECISIONS.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [Module Workflows & RBAC](docs/WORKFLOWS.md)
