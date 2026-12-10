import type { Role } from "@prisma/client";

export const PERMISSIONS = {
  ADMIN_USERS_MANAGE: "ADMIN_USERS_MANAGE",
  ADMIN_SETTINGS_MANAGE: "ADMIN_SETTINGS_MANAGE",
  ADMIN_AUDIT_VIEW: "ADMIN_AUDIT_VIEW",
  PRODUCT_VIEW: "PRODUCT_VIEW",
  PRODUCT_WRITE: "PRODUCT_WRITE",
  SUPPLIER_VIEW: "SUPPLIER_VIEW",
  SUPPLIER_WRITE: "SUPPLIER_WRITE",
  PR_CREATE: "PR_CREATE",
  PR_APPROVE: "PR_APPROVE",
  PO_CREATE: "PO_CREATE",
  PO_APPROVE: "PO_APPROVE",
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
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set<Permission>(Object.values(PERMISSIONS)),
  INVENTORY_MANAGER: new Set<Permission>([
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.PRODUCT_WRITE,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.PR_CREATE,
    PERMISSIONS.GRN_VERIFY_DISCREPANCY,
    PERMISSIONS.ISSUE_CREATE,
    PERMISSIONS.ISSUE_APPROVE,
    PERMISSIONS.RETURN_CREATE,
    PERMISSIONS.ADJUSTMENT_REQUEST,
    PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL,
    PERMISSIONS.TRANSFER_REQUEST,
    PERMISSIONS.TRANSFER_APPROVE,
    PERMISSIONS.RECONCILE_RUN,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.TQM_VIEW,
    PERMISSIONS.TQM_WRITE,
  ]),
  PURCHASE_MANAGER: new Set<Permission>([
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.SUPPLIER_WRITE,
    PERMISSIONS.PR_CREATE,
    PERMISSIONS.PR_APPROVE,
    PERMISSIONS.PO_CREATE,
    PERMISSIONS.SEARCH_AND_BENCHMARK,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.TQM_VIEW,
  ]),
  STOREKEEPER: new Set<Permission>([
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.SUPPLIER_VIEW,
    PERMISSIONS.PR_CREATE,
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
};

export const ROLE_META: Record<Role, { label: string; badgeClass: string; summary: string }> = {
  ADMIN: {
    label: "Admin",
    badgeClass: "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900",
    summary: "Users, RBAC, system thresholds, PO approvals, high-impact adjustments & full audit",
  },
  INVENTORY_MANAGER: {
    label: "Inventory Manager",
    badgeClass: "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    summary: "Product master, normal adjustment approvals, transfer approvals, GRN discrepancy verification & reconciliation",
  },
  PURCHASE_MANAGER: {
    label: "Purchase Manager",
    badgeClass: "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    summary: "Suppliers, PR approvals, PO preparation & procurement tracking",
  },
  STOREKEEPER: {
    label: "Storekeeper",
    badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    summary: "Physical GRN receiving, material issues/returns, transfer dispatch/receipt & adjustment requests",
  },
};

export function hasPermission(role: Role, permission: Permission): boolean {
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
