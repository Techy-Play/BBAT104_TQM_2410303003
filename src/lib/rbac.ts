import type { Role } from "@prisma/client";

export const PERMISSIONS = {
  DASHBOARD_VIEW: "DASHBOARD_VIEW",
  ADMIN_USERS_MANAGE: "ADMIN_USERS_MANAGE",
  ADMIN_ROLES_MANAGE: "ADMIN_ROLES_MANAGE",
  ADMIN_SETTINGS_MANAGE: "ADMIN_SETTINGS_MANAGE",
  ADMIN_AUDIT_VIEW: "ADMIN_AUDIT_VIEW",
  PRODUCT_VIEW: "PRODUCT_VIEW",
  PRODUCT_WRITE: "PRODUCT_WRITE",
  PRODUCT_DELETE: "PRODUCT_DELETE",
  SUPPLIER_VIEW: "SUPPLIER_VIEW",
  SUPPLIER_WRITE: "SUPPLIER_WRITE",
  PURCHASING_VIEW: "PURCHASING_VIEW",
  PR_CREATE: "PR_CREATE",
  PR_APPROVE: "PR_APPROVE",
  PO_CREATE: "PO_CREATE",
  PO_APPROVE: "PO_APPROVE",
  INVOICE_CREATE: "INVOICE_CREATE",
  INVOICE_APPROVE: "INVOICE_APPROVE",
  INVENTORY_VIEW: "INVENTORY_VIEW",
  GRN_RECEIVE: "GRN_RECEIVE",
  GRN_VERIFY_DISCREPANCY: "GRN_VERIFY_DISCREPANCY",
  ISSUE_CREATE: "ISSUE_CREATE",
  ISSUE_APPROVE: "ISSUE_APPROVE",
  RETURN_CREATE: "RETURN_CREATE",
  ADJUSTMENT_REQUEST: "ADJUSTMENT_REQUEST",
  ADJUSTMENT_APPROVE_NORMAL: "ADJUSTMENT_APPROVE_NORMAL",
  ADJUSTMENT_APPROVE_HIGH: "ADJUSTMENT_APPROVE_HIGH",
  TRANSFER_REQUEST: "TRANSFER_REQUEST",
  TRANSFER_APPROVE: "TRANSFER_APPROVE",
  TRANSFER_DISPATCH_RECEIVE: "TRANSFER_DISPATCH_RECEIVE",
  RECONCILE_RUN: "RECONCILE_RUN",
  SEARCH_AND_BENCHMARK: "SEARCH_AND_BENCHMARK",
  REPORTS_VIEW: "REPORTS_VIEW",
  REPORTS_EXPORT: "REPORTS_EXPORT",
  TQM_VIEW: "TQM_VIEW",
  TQM_WRITE: "TQM_WRITE",
  POS_ACCESS: "POS_ACCESS",
  POS_SELL: "POS_SELL",
  POS_HISTORY_VIEW: "POS_HISTORY_VIEW",
  CUSTOMER_PORTAL_VIEW: "CUSTOMER_PORTAL_VIEW",
  CUSTOMER_ORDER_CREATE: "CUSTOMER_ORDER_CREATE",
  CUSTOMER_ORDER_MANAGE: "CUSTOMER_ORDER_MANAGE",
  SUPPLIER_PORTAL_VIEW: "SUPPLIER_PORTAL_VIEW",
  SUPPLIER_DISPATCH_CREATE: "SUPPLIER_DISPATCH_CREATE",
  PLATFORM_STORES_MANAGE: "PLATFORM_STORES_MANAGE",
  PLATFORM_STATS_VIEW: "PLATFORM_STATS_VIEW",
  PLATFORM_AUDIT_VIEW: "PLATFORM_AUDIT_VIEW",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionCatalogItem {
  key: Permission;
  code: string;
  label: string;
  description: string;
}

export interface PermissionModuleGroup {
  module: string;
  description: string;
  items: PermissionCatalogItem[];
}

export const PERMISSION_CATALOG: PermissionModuleGroup[] = [
  {
    module: "Dashboard",
    description: "Operational overview, KPIs, stock health charts, and quick-search summary",
    items: [
      {
        key: PERMISSIONS.DASHBOARD_VIEW,
        code: "dashboard.view",
        label: "View Operational Dashboard",
        description: "Access workspace overview widgets matched to assigned module permissions",
      },
    ],
  },
  {
    module: "Products",
    description: "Product master catalog, Q13 search, filters, and lifecycle management",
    items: [
      {
        key: PERMISSIONS.PRODUCT_VIEW,
        code: "products.view",
        label: "View Products",
        description: "Search, filter, sort, and inspect active/archived product details",
      },
      {
        key: PERMISSIONS.PRODUCT_WRITE,
        code: "products.write",
        label: "Create & Edit Products",
        description: "Add new products with optional opening stock and update product metadata",
      },
      {
        key: PERMISSIONS.PRODUCT_DELETE,
        code: "products.delete",
        label: "Deactivate / Discontinue Products",
        description: "Safely deactivate products while preserving stock history",
      },
    ],
  },
  {
    module: "Inventory",
    description: "GRN dock receiving, material issues, returns, threshold adjustments, and transfers",
    items: [
      {
        key: PERMISSIONS.INVENTORY_VIEW,
        code: "inventory.view",
        label: "View Inventory & Ledger",
        description: "Inspect warehouse balances, movement ledger, and transfers",
      },
      {
        key: PERMISSIONS.GRN_RECEIVE,
        code: "inventory.receive",
        label: "Record Physical GRN Receiving",
        description: "Count vendor deliveries against POs and create Goods Receipt Notes",
      },
      {
        key: PERMISSIONS.GRN_VERIFY_DISCREPANCY,
        code: "inventory.verify",
        label: "Verify GRN Discrepancies",
        description: "Review damaged, rejected, or excess items on GRNs (no self-verification)",
      },
      {
        key: PERMISSIONS.ISSUE_CREATE,
        code: "inventory.issue",
        label: "Create Material Issues",
        description: "Issue available stock cleanly with non-negative validation",
      },
      {
        key: PERMISSIONS.ISSUE_APPROVE,
        code: "inventory.issue.approve",
        label: "Approve Threshold Issues",
        description: "Approve or reject large material issues above configured limits",
      },
      {
        key: PERMISSIONS.RETURN_CREATE,
        code: "inventory.return",
        label: "Process Material Returns",
        description: "Return unused issued stock back into warehouse balance",
      },
      {
        key: PERMISSIONS.ADJUSTMENT_REQUEST,
        code: "inventory.adjust.request",
        label: "Request Stock Adjustments",
        description: "Submit gain, loss, or damage adjustment requests for approval",
      },
      {
        key: PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL,
        code: "inventory.adjust.approve_normal",
        label: "Approve Normal Adjustments",
        description: "Approve stock adjustments within standard quantity/value limits",
      },
      {
        key: PERMISSIONS.ADJUSTMENT_APPROVE_HIGH,
        code: "inventory.adjust.approve_high",
        label: "Approve High-Impact Adjustments",
        description: "Approve adjustments exceeding global quantity or monetary thresholds",
      },
      {
        key: PERMISSIONS.TRANSFER_REQUEST,
        code: "inventory.transfer.request",
        label: "Request Warehouse Transfers",
        description: "Create inter-warehouse stock transfer requests",
      },
      {
        key: PERMISSIONS.TRANSFER_APPROVE,
        code: "inventory.transfer.approve",
        label: "Approve Warehouse Transfers",
        description: "Approve pending stock transfers (non-self-approval enforced)",
      },
      {
        key: PERMISSIONS.TRANSFER_DISPATCH_RECEIVE,
        code: "inventory.transfer.execute",
        label: "Dispatch & Receive Transfers",
        description: "Confirm outbound dispatch and destination warehouse receipt",
      },
      {
        key: PERMISSIONS.RECONCILE_RUN,
        code: "inventory.reconcile",
        label: "Run Ledger Reconciliation",
        description: "Verify StockBalance equals immutable StockMovement history",
      },
    ],
  },
  {
    module: "Purchasing",
    description: "Purchase Requests (PR), Purchase Orders (PO), and multi-stage approvals",
    items: [
      {
        key: PERMISSIONS.PURCHASING_VIEW,
        code: "purchasing.view",
        label: "View Purchasing Workflows",
        description: "Inspect Purchase Requests and Purchase Orders",
      },
      {
        key: PERMISSIONS.PR_CREATE,
        code: "purchasing.request.create",
        label: "Create Purchase Requests",
        description: "Submit stock replenishment requests for manager review",
      },
      {
        key: PERMISSIONS.PR_APPROVE,
        code: "purchasing.request.approve",
        label: "Approve Purchase Requests",
        description: "Approve or reject Purchase Requests submitted by other staff",
      },
      {
        key: PERMISSIONS.PO_CREATE,
        code: "purchasing.order.create",
        label: "Prepare Purchase Orders",
        description: "Convert approved PRs or create POs for active vetted suppliers",
      },
      {
        key: PERMISSIONS.PO_APPROVE,
        code: "purchasing.order.approve",
        label: "Approve Purchase Orders",
        description: "Grant final authorization before POs are issued to suppliers",
      },
      {
        key: PERMISSIONS.INVOICE_CREATE,
        code: "purchasing.invoice.create",
        label: "Record Supplier Invoices (AP)",
        description: "Capture vendor invoices and run PO + GRN + Invoice 3-way matching",
      },
      {
        key: PERMISSIONS.INVOICE_APPROVE,
        code: "purchasing.invoice.approve",
        label: "Approve Variance & Pay Supplier Invoices",
        description: "Approve/reject 3-way variance holds and record AP vendor payments",
      },
    ],
  },
  {
    module: "Suppliers",
    description: "Vendor directory and active/inactive supplier lifecycle",
    items: [
      {
        key: PERMISSIONS.SUPPLIER_VIEW,
        code: "suppliers.view",
        label: "View Suppliers",
        description: "Inspect registered vendor directory and lead times",
      },
      {
        key: PERMISSIONS.SUPPLIER_WRITE,
        code: "suppliers.write",
        label: "Create & Edit Suppliers",
        description: "Register new suppliers and update vendor status/contact details",
      },
    ],
  },
  {
    module: "POS Billing",
    description: "Point-of-Sale invoicing with real-time stock checks and ledger deductions",
    items: [
      {
        key: PERMISSIONS.POS_ACCESS,
        code: "pos.access",
        label: "Access POS Billing Terminal",
        description: "Open Billing Cashier POS checkout workspace",
      },
      {
        key: PERMISSIONS.POS_SELL,
        code: "pos.sell",
        label: "Create POS Sales & Invoices",
        description: "Confirm walk-in/online sales; deducts stock strictly via movement ledger",
      },
      {
        key: PERMISSIONS.POS_HISTORY_VIEW,
        code: "pos.history.view",
        label: "View Own Billing History",
        description: "Inspect receipts and sales invoices created by the cashier",
      },
    ],
  },
  {
    module: "B2B Customer Portal",
    description: "Isolated business customer ordering, stock checks, and invoice access",
    items: [
      {
        key: PERMISSIONS.CUSTOMER_PORTAL_VIEW,
        code: "customer.portal.view",
        label: "Access Customer Portal",
        description: "View permitted catalog stock availability, own orders, and own invoices",
      },
      {
        key: PERMISSIONS.CUSTOMER_ORDER_CREATE,
        code: "customer.order.create",
        label: "Place B2B Customer Orders",
        description: "Submit isolated B2B orders routed through internal approval",
      },
      {
        key: PERMISSIONS.CUSTOMER_ORDER_MANAGE,
        code: "customer.order.manage",
        label: "Approve & Fulfill B2B Orders",
        description: "Internal staff permission to approve and fulfill pending B2B orders",
      },
    ],
  },
  {
    module: "Supplier Portal",
    description: "Isolated supplier PO tracking and non-stock-mutating dispatch notices",
    items: [
      {
        key: PERMISSIONS.SUPPLIER_PORTAL_VIEW,
        code: "supplier.portal.view",
        label: "Access Supplier Portal",
        description: "View Purchase Orders and delivery history strictly for own supplier",
      },
      {
        key: PERMISSIONS.SUPPLIER_DISPATCH_CREATE,
        code: "supplier.dispatch.create",
        label: "Submit Dispatch Notifications",
        description: "Notify incoming shipment without modifying warehouse stock balances",
      },
    ],
  },
  {
    module: "Reports & Search Lab",
    description: "Operational reports, formula-safe exports, and Q13 benchmark telemetry",
    items: [
      {
        key: PERMISSIONS.REPORTS_VIEW,
        code: "reports.view",
        label: "View Operational Reports",
        description: "View stock, valuation, reorder, movement, purchase, and activity reports",
      },
      {
        key: PERMISSIONS.REPORTS_EXPORT,
        code: "reports.export",
        label: "Export CSV / XLSX / PDF Reports",
        description: "Download report files with formula-injection protection",
      },
      {
        key: PERMISSIONS.SEARCH_AND_BENCHMARK,
        code: "search.benchmark",
        label: "Global Quick-Search & Benchmarks",
        description: "Run Ctrl+K quick search and Q13 database indexing benchmarks",
      },
    ],
  },
  {
    module: "TQM Quality Hub",
    description: "House of Quality, FMEA Risk Matrix, Defect Checksheet, Pareto, Fishbone & PDCA",
    items: [
      {
        key: PERMISSIONS.TQM_VIEW,
        code: "tqm.view",
        label: "View TQM Quality Hub",
        description: "Inspect read-only quality KPIs, FMEA, Pareto, Fishbone, and PDCA plans",
      },
      {
        key: PERMISSIONS.TQM_WRITE,
        code: "tqm.manage",
        label: "Log Defects & Manage PDCA",
        description: "Record defect logs, update FMEA scores, and manage PDCA cycles",
      },
    ],
  },
  {
    module: "User, Role & System Admin",
    description: "Users, custom roles, permissions builder, system thresholds, and audit trails",
    items: [
      {
        key: PERMISSIONS.ADMIN_USERS_MANAGE,
        code: "users.manage",
        label: "Manage Users & Accounts",
        description: "Create, edit, assign roles, reset passwords, and deactivate accounts",
      },
      {
        key: PERMISSIONS.ADMIN_ROLES_MANAGE,
        code: "roles.manage",
        label: "Manage Roles & Permissions",
        description: "Create, edit, configure permissions, and deactivate custom roles",
      },
      {
        key: PERMISSIONS.ADMIN_SETTINGS_MANAGE,
        code: "settings.manage",
        label: "Manage System Thresholds",
        description: "Configure currency symbol and quantity/value approval thresholds",
      },
      {
        key: PERMISSIONS.ADMIN_AUDIT_VIEW,
        code: "audit.view",
        label: "View Security & Audit Logs",
        description: "Inspect tamper-resistant AuditLog records (read-only)",
      },
    ],
  },
  {
    module: "Platform Governance (Super Admin)",
    description: "Multi-store lifecycle, Store Admin provisioning, and platform-wide oversight",
    items: [
      {
        key: PERMISSIONS.PLATFORM_STORES_MANAGE,
        code: "platform.stores.manage",
        label: "Manage Stores & Store Admins",
        description: "Create stores, provision Store Admins, and suspend or reactivate stores",
      },
      {
        key: PERMISSIONS.PLATFORM_STATS_VIEW,
        code: "platform.stats.view",
        label: "View Platform Statistics",
        description: "Inspect cross-store summary metrics without routine store editing access",
      },
      {
        key: PERMISSIONS.PLATFORM_AUDIT_VIEW,
        code: "platform.audit.view",
        label: "View Platform Audit Trail",
        description: "Inspect platform-level governance and security audit events",
      },
    ],
  },
];

export const ALL_PERMISSION_VALUES: Permission[] = Object.values(PERMISSIONS);
export const STORE_ADMIN_PERMISSION_VALUES: Permission[] = ALL_PERMISSION_VALUES.filter(
  (p) => !p.startsWith("PLATFORM_"),
);
export const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSION_VALUES);

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  SUPER_ADMIN: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PLATFORM_STORES_MANAGE,
    PERMISSIONS.PLATFORM_STATS_VIEW,
    PERMISSIONS.PLATFORM_AUDIT_VIEW,
    PERMISSIONS.ADMIN_AUDIT_VIEW,
    PERMISSIONS.TQM_VIEW,
    PERMISSIONS.REPORTS_VIEW,
  ]),
  ADMIN: new Set<Permission>(STORE_ADMIN_PERMISSION_VALUES),
  INVENTORY_MANAGER: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.PRODUCT_WRITE,
    PERMISSIONS.PRODUCT_DELETE,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.PR_CREATE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.GRN_VERIFY_DISCREPANCY,
    PERMISSIONS.ISSUE_CREATE,
    PERMISSIONS.ISSUE_APPROVE,
    PERMISSIONS.RETURN_CREATE,
    PERMISSIONS.ADJUSTMENT_REQUEST,
    PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL,
    PERMISSIONS.TRANSFER_REQUEST,
    PERMISSIONS.TRANSFER_APPROVE,
    PERMISSIONS.RECONCILE_RUN,
    PERMISSIONS.CUSTOMER_ORDER_MANAGE,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.TQM_VIEW,
    PERMISSIONS.TQM_WRITE,
  ]),
  PURCHASE_MANAGER: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.SUPPLIER_WRITE,
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.PR_CREATE,
    PERMISSIONS.PR_APPROVE,
    PERMISSIONS.PO_CREATE,
    PERMISSIONS.INVOICE_CREATE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.TQM_VIEW,
  ]),
  STOREKEEPER: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.PR_CREATE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.GRN_RECEIVE,
    PERMISSIONS.ISSUE_CREATE,
    PERMISSIONS.ISSUE_APPROVE,
    PERMISSIONS.RETURN_CREATE,
    PERMISSIONS.ADJUSTMENT_REQUEST,
    PERMISSIONS.TRANSFER_REQUEST,
    PERMISSIONS.TRANSFER_DISPATCH_RECEIVE,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.TQM_VIEW,
  ]),
  BILLING_CASHIER: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.POS_SELL,
    PERMISSIONS.POS_HISTORY_VIEW,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
  ]),
  TQM_AUDITOR: new Set<Permission>([
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.PURCHASING_VIEW,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.TQM_VIEW,
    PERMISSIONS.ADMIN_AUDIT_VIEW,
  ]),
  B2B_CUSTOMER: new Set<Permission>([
    PERMISSIONS.CUSTOMER_PORTAL_VIEW,
    PERMISSIONS.CUSTOMER_ORDER_CREATE,
  ]),
  SUPPLIER: new Set<Permission>([
    PERMISSIONS.SUPPLIER_PORTAL_VIEW,
    PERMISSIONS.SUPPLIER_DISPATCH_CREATE,
  ]),
  CUSTOM: new Set<Permission>([PERMISSIONS.DASHBOARD_VIEW]),
};

export interface RoleMetaInfo {
  label: string;
  badgeClass: string;
  summary: string;
  defaultRoute: string;
}

export const ROLE_META: Record<Role, RoleMetaInfo> = {
  SUPER_ADMIN: {
    label: "Super Admin",
    badgeClass: "bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950",
    summary: "Platform-wide store lifecycle, Store Admin provisioning, platform stats & quality summaries",
    defaultRoute: "/platform",
  },
  ADMIN: {
    label: "Store Administrator",
    badgeClass: "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900",
    summary: "Users, custom roles & permissions, system thresholds, PO approvals & full audit logs",
    defaultRoute: "/",
  },
  INVENTORY_MANAGER: {
    label: "Inventory Manager",
    badgeClass:
      "bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900",
    summary: "Product master, GRN discrepancy verification, adjustment/transfer approvals & ledger reconciliation",
    defaultRoute: "/",
  },
  PURCHASE_MANAGER: {
    label: "Purchase Manager",
    badgeClass:
      "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    summary: "Suppliers, PR approvals, PO preparation & procurement tracking",
    defaultRoute: "/",
  },
  STOREKEEPER: {
    label: "Storekeeper",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    summary: "Physical GRN receiving, material issues/returns, transfer dispatch/receipt & adjustment requests",
    defaultRoute: "/",
  },
  BILLING_CASHIER: {
    label: "Billing Cashier",
    badgeClass:
      "bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800",
    summary: "POS sales billing, stock availability validation & own invoice history",
    defaultRoute: "/pos",
  },
  TQM_AUDITOR: {
    label: "TQM Auditor",
    badgeClass:
      "bg-cyan-50 text-cyan-800 border border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800",
    summary: "Read-only compliance inspection across stock movements, audit logs, TQM Quality Hub & reports",
    defaultRoute: "/tqm",
  },
  B2B_CUSTOMER: {
    label: "B2B Customer",
    badgeClass:
      "bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
    summary: "Isolated customer portal for permitted product stock checks, own orders & own invoices",
    defaultRoute: "/customer",
  },
  SUPPLIER: {
    label: "Supplier",
    badgeClass:
      "bg-orange-50 text-orange-700 border border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800",
    summary: "Isolated vendor portal for assigned POs and dispatch notifications (no direct stock access)",
    defaultRoute: "/supplier",
  },
  CUSTOM: {
    label: "Custom Role",
    badgeClass:
      "bg-zinc-100 text-zinc-800 border border-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700",
    summary: "Administrator-defined custom role with granular module permissions",
    defaultRoute: "/",
  },
};

export function hasPermission(
  role: Role,
  permission: Permission,
  customPermissions?: ReadonlySet<string> | readonly string[] | null,
): boolean {
  if (customPermissions) {
    if (customPermissions instanceof Set) {
      return customPermissions.has(permission);
    }
    return (customPermissions as readonly string[]).includes(permission);
  }
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export class AuthError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "AuthError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class SelfApprovalError extends Error {
  constructor(message = "Self-approval is prohibited: requester cannot approve their own request.") {
    super(message);
    this.name = "SelfApprovalError";
  }
}

export function assertNotSelfApproval(requesterId: string, actorId: string): void {
  if (requesterId === actorId) {
    throw new SelfApprovalError();
  }
}

export interface StoreScopedActor {
  storeId: string | null;
  storeStatus?: "ACTIVE" | "SUSPENDED" | null;
  isSuperAdmin?: boolean;
}

/**
 * Ensures a store-scoped actor has an assigned active storeId.
 * Never trusts client-provided store IDs.
 */
export function requireStoreScope(actor: StoreScopedActor): string {
  if (!actor.storeId) {
    throw new ForbiddenError("Store assignment is required for this operation.");
  }
  if (actor.storeStatus === "SUSPENDED") {
    throw new ForbiddenError("Your assigned store is currently suspended.");
  }
  return actor.storeId;
}

/**
 * Verifies a fetched database record belongs to the actor's assigned store.
 */
export function assertRecordStore(
  actor: StoreScopedActor,
  recordStoreId: string | null | undefined,
  entityLabel = "record",
): void {
  if (actor.isSuperAdmin) return;
  const actorStoreId = requireStoreScope(actor);
  if (!recordStoreId || recordStoreId !== actorStoreId) {
    throw new ForbiddenError(`Cross-store access denied for this ${entityLabel}.`);
  }
}
