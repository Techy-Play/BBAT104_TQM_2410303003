# Stakeholder Analysis — StockFlow

**Course**: BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Student Roll Number**: `2410303003`  
**Assigned Goal**: Q13 – Faster Search & Retrieval

---

## 1. Stakeholder Profiles & System Interactions

| Stakeholder | Operational Role | Primary Goals & Needs (VOC) | Core Responsibilities | System Modules & Key Permissions |
| :--- | :--- | :--- | :--- | :--- |
| **Admin** | System & Governance Administrator (`admin@stockflow.demo`) | Enforce role separation, prevent unauthorized threshold overrides, audit security denials, manage user lifecycles. | Provision/deactivate accounts, increment `tokenVersion` on session revocation, set thresholds (`25` units / `₹10,000`), approve POs and high-impact adjustments. | All modules: `/admin`, `/purchases` (`PO_APPROVE`), `/inventory` (`ADJUSTMENT_APPROVE_HIGH`), `/reports` (`REPORTS_EXPORT`), `/tqm` (`TQM_WRITE`), `/benchmarks`. |
| **Inventory Manager** | Warehouse & Catalog Supervisor (`inventory@stockflow.demo`) | Maintain 100% physical-vs-ledger accuracy, verify GRN discrepancies, prevent stockouts, monitor quality defects & Q13 search speed. | Create/update product master data, verify GRN damaged/rejected/excess lots, approve normal adjustments, large issues & transfers, run reconciliation, lead PDCA/FMEA updates. | `/products` (`PRODUCT_WRITE`), `/receiving` (`GRN_VERIFY_DISCREPANCY`), `/inventory`, `/warehouses`, `/reports` (`REPORTS_EXPORT`), `/tqm` (`TQM_WRITE`), `/benchmarks`. |
| **Purchase Manager** | Procurement & Vendor Manager (`purchase@stockflow.demo`) | Onboard active vetted suppliers, convert PRs to POs quickly, track vendor on-time & defect rates, export procurement reports. | Register/deactivate suppliers, approve PRs (non-self), prepare POs, review GRN fulfillment & export CSV/XLSX/PDF procurement summaries. | `/suppliers` (`SUPPLIER_WRITE`), `/purchases` (`PR_APPROVE`, `PO_CREATE`), `/reports` (`REPORTS_EXPORT`), `/tqm` (read-only), `/products` (view). |
| **Storekeeper** | Floor Receiving & Dispatch Operator (`storekeeper@stockflow.demo`) | Rapidly look up SKUs/barcodes during receiving & issuing, confirm partial GRNs, dispatch/receive transfers, and issue stock without errors. | Submit PRs, record physical GRNs, execute material issues/returns, dispatch & confirm warehouse transfers, raise adjustment requests. | `/receiving` (`GRN_RECEIVE`), `/inventory` (`ISSUE_CREATE`, `RETURN_CREATE`, `ADJUSTMENT_REQUEST`), `/warehouses` (`TRANSFER_DISPATCH_RECEIVE`), `/reports` (**view-only**, `403` on export). |
| **Academic Evaluator** | BBAT104 Instructor / Live Review Examiner | Verify real multi-user persistence, non-cosmetic RBAC, atomic stock integrity, honest Q13 millisecond telemetry, and TQM integration. | Evaluate live workflow demonstrations across all 4 demo accounts, inspect PostgreSQL query plans, TQM artifacts, and documentation rigor. | All modules reviewed during demonstration + GitHub `main`/`develop` and `docs/`. |

---

## 2. Power / Interest Mapping

```mermaid
flowchart TB
    subgraph HighPower_HighInterest["Manage Closely (High Power, High Interest)"]
        Admin["Admin (System Owner)"]
        IM["Inventory Manager (Ledger & Quality Owner)"]
        Eval["Academic Evaluator (BBAT104 Examiner)"]
    end
    subgraph HighPower_MedInterest["Keep Satisfied / Engaged (Medium-High Power)"]
        PM["Purchase Manager (Vendor & Procurement Control)"]
    end
    subgraph StandardPower_HighInterest["Keep Informed & Supported (High Operational Interest)"]
        SK["Storekeeper (Daily Floor Operator — Fast Search & Error-Proofing)"]
    end
```

---

## 3. Role-to-Module Interaction Matrix

| Module / Route | Admin | Inventory Manager | Purchase Manager | Storekeeper |
| :--- | :--- | :--- | :--- | :--- |
| `/` Workspace Overview & Analytics | Full View + Quick Search | Full View + Quick Search | Full View + Quick Search | Full View + Quick Search |
| `/products` Catalog & Q13 Filters | View + Create/Edit + Presets (`PROPOSED`) | View + Create/Edit + Presets (`PROPOSED`) | View + Search + Presets (`PROPOSED`) | View + Search + Presets (`PROPOSED`) |
| `/suppliers` Vendor Directory | View Only | View Only | Full CRUD + Deactivate | View Only |
| `/purchases` PR & PO Workflow | Create PR + Approve PR/PO | Create PR | Create/Approve PR + Prepare PO | Create PR |
| `/receiving` GRNs & Discrepancies | Receive + Verify Discrepancies | Verify Discrepancies | Track PO Status | Record GRN + Partial Deliveries |
| `/inventory` Issues, Returns & Adj. | Full Ops + Mandatory High-Impact Approve | Approve Large Issues & Normal Adj. + Reconcile | View Only | Issues, Returns, Adj. Requests |
| `/warehouses` Stock & Transfers | Request + Approve + Dispatch/Receive | Request + Approve | View Only | Request + Dispatch + Destination Receive |
| `/benchmarks` Q13 1K/10K/25K Lab | Seed + Run Benchmarks | Seed + Run Benchmarks | Run Benchmarks | Run Benchmarks |
| `/reports` Reports & Exports | View + CSV/XLSX/PDF Export | View + CSV/XLSX/PDF Export | View + CSV/XLSX/PDF Export | **View Only** (Exports blocked `403`) |
| `/tqm` TQM & Quality Hub | View + FMEA/Defect/PDCA Write | View + FMEA/Defect/PDCA Write | Read-Only View | Read-Only View |
| `/admin` RBAC & Governance | Full Access | Blocked (`403`) | Blocked (`403`) | Blocked (`403`) |
