# User Manual — StockFlow

**Platform**: StockFlow – Intelligent Inventory & Operations Management System  
**Audience**: Storekeepers, Inventory Managers, Purchase Managers, Administrators, and Academic Evaluators

---

## 1. Authentication & Role Sessions (`/login`)

1. Navigate to `/login` (unauthenticated access to any protected route redirects automatically to `/login?callbackUrl=...` preserving the current host and port).
2. On Preview / local environments (`VERCEL_ENV !== "production"`), quick-fill academic demo buttons appear on `/login` covering the platform Super Admin, Store Admins (`SF-MAIN`, `TZ-001`), operational roles, Billing Cashier, TQM Auditor, B2B Customer, and Supplier accounts. In Production (`https://ihgst-portal.quest`), the demo panel is disabled and users sign in directly with assigned credentials.
3. Click **Sign Out** at the bottom of the left sidebar (desktop) or inside the mobile menu drawer to revoke your browser session and return to `/login`.

---

## 2. Dashboard Analytics & Global Quick Search (`/`, `Ctrl+K` / `Cmd+K`)

1. **KPI Summary Cards**: View live Active Products, On-Hand Stock Valuation (`Global WAC`), separate In-Transit Valuation, and Open POs / Low-Stock count.
2. **Global Quick Search (`Ctrl+K` / `Cmd+K`)**: Press `Ctrl+K` (Windows/Linux) or `Cmd+K` (macOS) from any workspace—or click **Quick Search...** in the header/dashboard card—to open the command dialog.
   - Debounced queries search across **Products**, **Suppliers**, **Purchase Orders**, **Goods Receipts**, and **Warehouse Transfers**.
   - Use `↑` / `↓` arrow keys and press `Enter` to jump directly to a record, or `Esc` to close. Live **DB**, **API**, and **Client** timings display in milliseconds at the bottom of the dialog.
3. **Live Analytics Charts**: Review the Recharts 30-day Inbound vs. Outbound ledger trend, Category Valuation chart, 30-day Turnover Ratio, Fast/Slow-Moving SKUs, Low-Stock Watchlist, and Recent Transactions table.

---

## 3. Product Catalog & Q13 Advanced Search (`/products`)

- **Filtering & Sorting**: Combine text queries (SKU, barcode, name, description), Category, Preferred Supplier, Warehouse, Stock State (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`), Lifecycle Status, and Created Date ranges, with deterministic `ASC` / `DESC` sorting by Date, Name, Quantity, WAC, or Selling Price.
- **PostgreSQL Query Plan Inspection**: Toggle **EXPLAIN Plan** to inspect the live PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` scan nodes, indexes used, execution time, and buffer hits/reads alongside client/API/DB ms latencies.
- **Saved Search Presets (`PROPOSED` 5th Q13 Feature)**: Enter a preset name and click **Save Current Filter** to store user-scoped filter/sort combinations, or click a saved pill to reapply it. *(Explicitly labeled **`PROPOSED` — awaiting instructor confirmation**.)*
- **Product Creation & Edit Rules (`ADMIN`, `INVENTORY_MANAGER`)**: Click **New Product** to register a unique SKU and optionally initialize a single opening warehouse quantity (`OPENING_STOCK` ledger movement). Stock quantity cannot be edited directly in the **Edit Product** dialog; deactivate obsolete items instead of deleting history.

---

## 4. Suppliers (`/suppliers`)

- View active/inactive vendors, lead times, and live GRN quality acceptance metrics.
- **`PURCHASE_MANAGER` / `ADMIN`**: Register new suppliers (`Create Supplier`), update contact info, or toggle `ACTIVE`/`INACTIVE` status (`INACTIVE` suppliers cannot be assigned to new POs).

---

## 5. Procurement Workflow: PR → PO → GRN (`/purchases`, `/receiving`)

1. **Create Purchase Request (`/purchases`)**: `STOREKEEPER`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`, or `ADMIN` selects a destination warehouse, products, and quantities.
2. **Approve PR (`PURCHASE_MANAGER` or `ADMIN`, never requester)**: Approve pending PRs or convert an approved PR into a Purchase Order draft.
3. **Prepare & Approve PO (`/purchases`)**: `PURCHASE_MANAGER` or `ADMIN` prepares the PO against an **active** supplier. An **`ADMIN`** other than the PO creator must approve the PO before receiving begins.
4. **Record Goods Receipt (`/receiving`)**: `STOREKEEPER` (or `ADMIN`) selects an approved/partially-received PO and enters `accepted`, `damaged`, `rejected`, and `excess` quantities (`accepted + damaged + rejected + excess === received`).
   - `accepted` quantities (up to remaining open PO quantity) post immediately to `StockBalance`, write `StockMovement(GRN_IN)`, and recalculate Global WAC.
   - Any `damaged`, `rejected`, or `excess` quantity enters **`DISCREPANCY_PENDING`** for verification by `INVENTORY_MANAGER` or `ADMIN` (not the GRN receiver). Undelivered ordered quantities stay open on `PARTIALLY_RECEIVED` POs.
5. **Supplier Invoices & 3-Way AP Matching (`/purchases` → `3-Way Invoices & AP`)**: `PURCHASE_MANAGER` or `ADMIN` records vendor invoices against approved/received POs. StockFlow automatically compares PO ordered qty & unit cost, cumulative GRN accepted qty, and invoiced qty & unit cost. Exact matches become `MATCHED`; any variance triggers `VARIANCE_HOLD` requiring a different authorized `ADMIN` (`INVOICE_APPROVE`) to approve or reject with a reason before recording partial or full AP payments.

---

## 6. Inventory Operations, Reconciliation & Ledger (`/inventory`)

- **Material Issues & Returns**: Create issues (`STOREKEEPER`, `INVENTORY_MANAGER`, `ADMIN`). Issues exceeding configured thresholds (`> 25` units or `> ₹10,000` by default) stay `PENDING_APPROVAL` until non-self approval by `INVENTORY_MANAGER` or `ADMIN`. Material returns must reference a `COMPLETED` issue and never exceed `issuedQty - returnedQty`.
- **Stock Adjustments**: Requests for `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `DAMAGED`, or `LOST` require approval (`INVENTORY_MANAGER` for normal variance; mandatory **`ADMIN`** approval when quantity or value exceeds configured thresholds).
- **Ledger & Reconciliation**: Inspect immutable `StockMovement` records and click **Run Ledger Reconciliation** (`ADMIN` / `INVENTORY_MANAGER`) to verify `SUM(quantityDelta) === StockBalance.quantityOnHand`.

---

## 7. Multi-Warehouse Stock & 4-Stage Transfers (`/warehouses`)

1. **Request**: `STOREKEEPER`, `INVENTORY_MANAGER`, or `ADMIN` requests a transfer between distinct source and destination warehouses.
2. **Approve**: `INVENTORY_MANAGER` or `ADMIN` (non-self) approves.
3. **Dispatch**: Source `STOREKEEPER` (or `ADMIN`) dispatches stock (`TRANSFER_OUT`), moving stock into in-transit valuation.
4. **Receive**: Destination `STOREKEEPER` (or `ADMIN`) confirms `receivedQty <= dispatchedQty`. Any shortfall (`dispatchedQty - receivedQty`) requires a reason and records `StockMovement(TRANSIT_LOSS)` plus a `DefectLog` alert.

---

## 8. Q13 Performance Benchmarking Lab (`/benchmarks`)

1. Verify all three isolated datasets (`1,000`, `10,000`, `25,000` rows) show **`Ready`** (or seed them as `ADMIN` / `INVENTORY_MANAGER`).
2. Select dataset scale, search strategy (**Indexed `BTREE + pg_trgm GIN`** vs. **Unindexed Sequential Scan**), filter profile (`NAME_SUBSTRING`, `SKU_EXACT`, `CATEGORY_AND_PRICE`), iteration count (`1–15`), and Cold vs. Warm cache mode.
3. Click **Run Isolated Benchmark** to inspect live `EXPLAIN (ANALYZE, BUFFERS)` scan nodes/index names/buffer hits alongside persisted `Min / Avg / Median / Max` DB, API, and Client timings.

---

## 9. Operational Reports & Exports (`/reports`)

1. Choose from 6 live reports (**Warehouse Stock**, **Stock Valuation**, **Movement Ledger**, **Low-Stock**, **Purchases**, **User Activity**) and apply Warehouse, Category, Supplier, Query, or Date filters.
2. **`ADMIN`, `INVENTORY_MANAGER`, `PURCHASE_MANAGER`**: Download formula-safe **CSV**, **XLSX**, or **PDF** files.
3. **`STOREKEEPER`**: View live report previews (`REPORTS_VIEW`); bulk export controls are restricted (`HTTP 403` enforced server-side).

---

## 10. TQM & Quality Assurance Hub (`/tqm`)

- **House of Quality & Live KPIs**: Review VOC-to-CTQ traceability and real-time reconciliation, 25K search speedups, GRN acceptance rates, defect counts, and RBAC blocks.
- **FMEA & RPN Calculator**: Authorized managers (`ADMIN`, `INVENTORY_MANAGER`) click **Recalculate** to update Severity/Occurrence/Detection (`1–10`) and recompute `RPN = S × O × D`.
- **Defect Checksheet, Pareto & 4M Fishbone**: Automatically populated by real GRN/Transfer discrepancies or authorized manual submissions; displays empty states cleanly when no defects exist.
- **PDCA Cycles**: Track real `PLAN -> DO -> CHECK -> ACT -> COMPLETED` improvement cycles with baseline vs. target vs. measured metrics.

---

## 11. Admin & Governance Console (`/admin` — Store `ADMIN`)

- Create/deactivate store users, assign predefined or custom roles (`CustomRole`), reset passwords, revoke active JWT sessions via `tokenVersion`, configure per-store currency & approval thresholds (`adjustmentQtyThreshold`, `adjustmentValueThreshold`, `issueQtyThreshold`, `issueValueThreshold`), and filter/export the store `AuditLog` security trail.

---

## 12. Platform Administration (`/platform` — `SUPER_ADMIN`)

- Create new independent stores with initial Store Admin provisioning, suspend or reactivate stores (immediately blocking suspended store users), and monitor platform-wide statistics without editing routine store inventory.

---

## 13. POS Billing, B2B Customer & Supplier Portals (`/pos`, `/customer`, `/supplier`)

- **POS Billing (`/pos` — `BILLING_CASHIER` / `ADMIN`)**: Press `Ctrl+I` to quick-search active in-stock products (zero-stock items disabled), complete sales with GST and PDF receipts (`POS_SALE_OUT`), and process verified POS returns (`RETURN_IN`).
- **B2B Customer Portal (`/customer` — `B2B_CUSTOMER` / managers)**: Wholesale buyers browse active stores and submit/track multi-store orders; managers approve (`CUSTOMER_ORDER_OUT`), reject with reason, or mark payment settled.
- **Supplier Portal (`/supplier` — `SUPPLIER`)**: Vendors view assigned POs and submit advance dispatch tracking without directly altering warehouse stock.

---

## 14. Notification Bell & Notification Centre (`/notifications`)

- Click the header **Bell** icon to view unread role- and store-scoped workflow alerts (low stock, PR/PO approvals, GRN discrepancies, 3-way invoice holds, B2B orders, dispatches).
- Click **Open Notification Centre** (`/notifications`) to search alerts, filter by read status or category, paginate history, mark items read, or clear read alerts.
