# Stakeholder Analysis — StockFlow

**Course**: BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Student Roll Number**: `2410303003`  
**Assigned Goal**: Q13 – Faster Search & Retrieval

---

## 1. Stakeholder Profiles & System Interactions

| Stakeholder | Operational Role | Primary Goals & Needs (VOC) | Core Responsibilities | System Modules & Key Permissions |
| :--- | :--- | :--- | :--- | :--- |
| **Super Admin** | Platform Governance Administrator (`SUPER_ADMIN`) | Manage multi-store lifecycle and platform oversight without interfering in individual store stock. | Create/suspend/reactivate stores, provision Store Admins, monitor platform-wide statistics and audit trails. | `/platform` (`PLATFORM_STORES_MANAGE`, `PLATFORM_STATS_VIEW`, `PLATFORM_AUDIT_VIEW`), read-only `/tqm` & `/reports`. |
| **Store Admin** | Store System & Governance Administrator (`ADMIN`) | Enforce store-level role separation, prevent self-approval, govern thresholds, and authorize financial commitments. | Manage store users & custom roles, configure store currency/thresholds (`25` units / `₹10,000`), approve POs, high-impact adjustments, and 3-way AP invoice variances/payments. | Store-scoped `/admin`, `/purchases` (`PO_APPROVE`, `INVOICE_APPROVE`), `/inventory`, `/reports` (`REPORTS_EXPORT`), `/tqm`, `/benchmarks`, `/notifications`. |
| **Inventory Manager** | Warehouse & Catalog Supervisor (`INVENTORY_MANAGER`) | Maintain 100% physical-vs-ledger accuracy, verify GRN discrepancies, prevent stockouts, monitor quality & Q13 search speed. | Create/update products, verify GRN damaged/rejected/excess lots, approve normal adjustments, large issues, transfers & B2B orders, run reconciliation, update FMEA/PDCA. | `/products` (`PRODUCT_WRITE`), `/receiving` (`GRN_VERIFY_DISCREPANCY`), `/inventory`, `/warehouses`, `/customer` (`CUSTOMER_ORDER_MANAGE`), `/reports`, `/tqm`, `/benchmarks`. |
| **Purchase Manager** | Procurement & Vendor Manager (`PURCHASE_MANAGER`) | Onboard vetted suppliers, convert PRs to POs quickly, record supplier invoices for 3-way matching, and track vendor quality. | Register/deactivate suppliers, approve PRs (non-self), prepare POs, record supplier invoices (`INVOICE_CREATE`), export procurement reports. | `/suppliers` (`SUPPLIER_WRITE`), `/purchases` (`PR_APPROVE`, `PO_CREATE`, `INVOICE_CREATE`), `/reports` (`REPORTS_EXPORT`), `/tqm` (read-only), `/products` (view). |
| **Storekeeper** | Floor Receiving & Dispatch Operator (`STOREKEEPER`) | Rapidly look up SKUs/barcodes during receiving & issuing, confirm partial GRNs, dispatch/receive transfers without errors. | Submit PRs, record physical GRNs, execute material issues/returns, dispatch & confirm warehouse transfers, raise adjustment requests. | `/receiving` (`GRN_RECEIVE`), `/inventory` (`ISSUE_CREATE`, `RETURN_CREATE`, `ADJUSTMENT_REQUEST`), `/warehouses` (`TRANSFER_DISPATCH_RECEIVE`), `/reports` (**view-only**, `403` on export). |
| **Billing Cashier** | Front-Counter POS Operator (`BILLING_CASHIER`) | Bill customers quickly using `Ctrl+I` product search without overselling out-of-stock SKUs. | Create POS sales with GST & PDF receipts, process verified POS returns. | `/pos` (`POS_ACCESS`, `POS_SELL`, `POS_HISTORY_VIEW`), `/products` (view), `/notifications`. |
| **TQM Auditor** | Independent Quality & Compliance Auditor (`TQM_AUDITOR`) | Verify quality compliance, FMEA/Pareto metrics, and tamper-resistant audit logs with zero write bias. | Review FMEA, Defect Checksheets, PDCA cycles, operational reports/exports, and filtered Audit Trail. | Read-only `/tqm`, `/reports` (`REPORTS_EXPORT`), `/admin` Audit Trail (`ADMIN_AUDIT_VIEW`), `/products`, `/inventory`, `/purchases`. |
| **B2B Customer** | Multi-Store Wholesale Buyer (`B2B_CUSTOMER`) | Browse active stores and place/track wholesale orders seamlessly from one account. | Submit B2B orders across active stores, cancel pending orders, download commercial invoices. | `/customer` (`CUSTOMER_PORTAL_VIEW`, `CUSTOMER_ORDER_CREATE`), `/notifications`. |
| **Supplier** | External Vendor Portal User (`SUPPLIER`) | View assigned POs and submit advance shipment dispatches without accessing internal store inventory. | Review assigned vendor POs, log carrier/tracking dispatch notices. | `/supplier` (`SUPPLIER_PORTAL_VIEW`, `SUPPLIER_DISPATCH_CREATE`), `/notifications`. |
| **Academic Evaluator** | BBAT104 Instructor / Live Review Examiner | Verify genuine multi-user persistence, non-cosmetic RBAC, atomic stock integrity, honest Q13 telemetry, and TQM integration. | Evaluate live workflows across roles, inspect PostgreSQL query plans, TQM artifacts, and documentation rigor. | All modules reviewed during live demo + GitHub `main` and `docs/`. |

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
