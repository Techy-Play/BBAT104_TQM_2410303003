# StockFlow — Final User & Operations Guide

**System:** StockFlow — Multi-Store Inventory, Procurement, AP & TQM Platform  
**Version:** Engineering Upgrade (`M0–M14.5`, `M5`, `M10`, `Q13`)

---

## 1. Platform Hierarchy & Roles

- **Platform Super Admin (`SUPER_ADMIN`)** (`/platform`): Creates and suspends/reactivates stores, provisions Store Admins, and monitors platform-wide health without editing routine store inventory.
- **Store Administrator (`ADMIN`)**: Manages store users, custom roles, store settings (currency & approval thresholds), PO approvals, high-tier adjustment approvals, and 3-way invoice variance approvals/payments.
- **Inventory Manager (`INVENTORY_MANAGER`)**: Manages products, stock issues, normal adjustments, warehouse transfers, GRN discrepancy verification, B2B order approvals, and TQM logs.
- **Purchase Manager (`PURCHASE_MANAGER`)**: Manages suppliers, approves PRs, prepares POs, and records Supplier Invoices for 3-way matching.
- **Storekeeper (`STOREKEEPER`)**: Raises PRs, receives Goods Receipts (GRNs), records material issues/returns, dispatches/receives transfers, and views reports.
- **Billing Cashier (`BILLING_CASHIER`)** (`/pos`): Operates the Point-of-Sale terminal (`Ctrl+I` product quick-search, stock-checked checkout, and POS returns).
- **TQM Auditor (`TQM_AUDITOR`)** (`/tqm`, `/reports`): Read-only access to FMEA, Defect Logs, Pareto/Fishbone, PDCA, Audit Logs, and operational exports.
- **B2B Customer (`B2B_CUSTOMER`)** (`/customer`): Places and tracks orders across active stores from a single account.
- **Supplier (`SUPPLIER`)** (`/supplier`): Views assigned POs and submits dispatch notices without altering warehouse stock directly.

---

## 2. Core Workflows

### A. Q13 Faster Search & Retrieval
- Press **`Ctrl+K`** (or **`Cmd+K`**) anywhere to open **Global Quick Search** across products, suppliers, and warehouses.
- Use `/products` for multi-criteria filtering (category, stock status, supplier, date range) and multi-column sorting.
- Visit `/benchmarks` to run live isolated `1K` / `10K` / `25K` indexed (`BTREE` + `pg_trgm` GIN) vs. unindexed search comparisons.

### B. Procurement -> Receiving -> 3-Way AP Matching (M4 + M5)
1. **Purchase Request (`/purchases`)**: Storekeeper / Inventory Manager / Purchase Manager raises PR -> another authorized user approves (`no-self-approval`).
2. **Purchase Order (`/purchases`)**: Purchase Manager prepares PO -> Store Admin approves PO.
3. **Goods Receipt (`/receiving`)**: Storekeeper records accepted/damaged/rejected/excess quantities; accepted quantities update `StockBalance` and Global WAC immediately; discrepancies require verification by another user.
4. **3-Way Invoices & AP (`/purchases` -> `3-Way Invoices & AP`)**:
   - Purchase Manager or Admin records a Vendor Invoice against an approved/received PO.
   - StockFlow automatically compares **PO Ordered Qty & Cost** vs **Cumulative GRN Accepted Qty** vs **Invoiced Qty & Cost**.
   - Exact matches become **`MATCHED`** and ready for payment; any quantity or unit-cost discrepancy triggers **`VARIANCE_HOLD`** requiring a different user with `INVOICE_APPROVE` (Admin) to approve or reject with a reason.
   - Authorized AP users record partial or full payments (`PARTIALLY_PAID` / `PAID`) only on `MATCHED` or `APPROVED_WITH_VARIANCE` invoices.

### C. Notification Bell & Notification Centre (M10)
- Click the header **Bell** icon to see unread role/store-scoped alerts (low stock, PR/PO approvals, variance holds, B2B orders, dispatches).
- Click **"Open Notification Centre"** (`/notifications`) to search, filter by read status or category, paginate history, mark items read, or clear read alerts.
