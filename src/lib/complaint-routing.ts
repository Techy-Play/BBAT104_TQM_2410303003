import type { ComplaintCategory, ComplaintPriority, ComplaintStatus, Role } from "@prisma/client";

export interface ComplaintCategoryMeta {
  value: ComplaintCategory;
  label: string;
  description: string;
  routingRule: string;
}

export const COMPLAINT_CATEGORIES: ComplaintCategoryMeta[] = [
  {
    value: "PLATFORM_UI_UX",
    label: "Platform UI / UX",
    description: "Layout, dark/light theme, mobile responsiveness, navigation, or usability issues.",
    routingRule: "Routes directly to Platform Super Admin",
  },
  {
    value: "PLATFORM_FUNCTIONALITY",
    label: "Platform Functionality / Bug",
    description: "Application errors, authentication, search/filters, exports, or system-wide bugs.",
    routingRule: "Routes directly to Platform Super Admin",
  },
  {
    value: "PRODUCT_QUALITY",
    label: "Product Quality / Defect",
    description: "Damaged goods, SKU mismatch, packaging defects, or stock item quality issues.",
    routingRule: "Routes to Store Inventory Manager (escalates to Store Admin / Super Admin)",
  },
  {
    value: "INVENTORY_INTERNAL",
    label: "Inventory & Warehouse Ops",
    description: "Stock balance discrepancies, transfers, material issues, or warehouse workflow issues.",
    routingRule: "Routes to Store Inventory Manager (escalates to Store Admin / Super Admin)",
  },
  {
    value: "SUPPLIER_PROCUREMENT",
    label: "Supplier & Procurement",
    description: "Supplier delays, PO/GRN mismatches, pricing disputes, or vendor service issues.",
    routingRule: "Routes to Store Purchase Manager (escalates to Store Admin / Super Admin)",
  },
  {
    value: "STORE_INTERNAL",
    label: "Store Operations / Internal",
    description: "Staff coordination, approval bottlenecks, POS counter, or internal store policy issues.",
    routingRule: "Routes to Store Administrator (escalates to Platform Super Admin if filed by Store Admin)",
  },
  {
    value: "OTHER",
    label: "Other / General",
    description: "Any other feedback, operational concern, or escalation.",
    routingRule: "Routes to Store Administrator (or Platform Super Admin if filed by Store Admin)",
  },
];

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  PLATFORM_UI_UX: "Platform UI / UX",
  PLATFORM_FUNCTIONALITY: "Platform Functionality / Bug",
  PRODUCT_QUALITY: "Product Quality / Defect",
  INVENTORY_INTERNAL: "Inventory & Warehouse Ops",
  SUPPLIER_PROCUREMENT: "Supplier & Procurement",
  STORE_INTERNAL: "Store Operations / Internal",
  OTHER: "Other / General",
};

export const COMPLAINT_PRIORITY_LABELS: Record<ComplaintPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
};

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  OPEN: "Open",
  IN_REVIEW: "In Review",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const ASSIGNEE_ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Platform Super Admin",
  ADMIN: "Store Administrator",
  INVENTORY_MANAGER: "Store Inventory Manager",
  PURCHASE_MANAGER: "Store Purchase Manager",
  STOREKEEPER: "Storekeeper",
  BILLING_CASHIER: "Billing Cashier",
  TQM_AUDITOR: "TQM Auditor",
  B2B_CUSTOMER: "B2B Customer",
  SUPPLIER: "Supplier",
  CUSTOM: "Custom Role",
};

/**
 * Resolves the target handler role based on complaint category and submitter hierarchy:
 * - Platform UI/UX & Functionality -> always SUPER_ADMIN.
 * - Product / Inventory -> INVENTORY_MANAGER for store staff/customers; escalates to ADMIN for managers/suppliers, and SUPER_ADMIN if filed by ADMIN.
 * - Supplier / Procurement -> PURCHASE_MANAGER for store staff; escalates to ADMIN for managers/suppliers, and SUPER_ADMIN if filed by ADMIN.
 * - Store Internal & Other -> ADMIN for all store roles/stakeholders; escalates to SUPER_ADMIN when filed by Store Admin (ADMIN).
 */
export function resolveComplaintAssignee(
  category: ComplaintCategory,
  submitterRole: Role,
): Role {
  if (category === "PLATFORM_UI_UX" || category === "PLATFORM_FUNCTIONALITY") {
    return "SUPER_ADMIN";
  }

  if (submitterRole === "SUPER_ADMIN" || submitterRole === "ADMIN") {
    return "SUPER_ADMIN";
  }

  if (category === "PRODUCT_QUALITY" || category === "INVENTORY_INTERNAL") {
    if (submitterRole === "INVENTORY_MANAGER" || submitterRole === "PURCHASE_MANAGER" || submitterRole === "SUPPLIER") {
      return "ADMIN";
    }
    return "INVENTORY_MANAGER";
  }

  if (category === "SUPPLIER_PROCUREMENT") {
    if (submitterRole === "PURCHASE_MANAGER" || submitterRole === "SUPPLIER") {
      return "ADMIN";
    }
    return "PURCHASE_MANAGER";
  }

  // STORE_INTERNAL and OTHER
  return "ADMIN";
}

export function canHandleComplaint(
  actor: { id: string; role: Role; storeId?: string | null; isSuperAdmin?: boolean },
  complaint: { storeId: string | null; assignedRole: Role; createdById: string },
): boolean {
  if (actor.isSuperAdmin || actor.role === "SUPER_ADMIN") {
    return complaint.assignedRole === "SUPER_ADMIN";
  }

  if (complaint.createdById === actor.id) {
    return false;
  }

  if (complaint.storeId && actor.storeId && complaint.storeId !== actor.storeId) {
    return false;
  }

  if (actor.role === "ADMIN") {
    return (
      complaint.assignedRole === "ADMIN" ||
      complaint.assignedRole === "INVENTORY_MANAGER" ||
      complaint.assignedRole === "PURCHASE_MANAGER"
    );
  }

  if (actor.role === "INVENTORY_MANAGER") {
    return complaint.assignedRole === "INVENTORY_MANAGER";
  }

  if (actor.role === "PURCHASE_MANAGER") {
    return complaint.assignedRole === "PURCHASE_MANAGER";
  }

  return false;
}
