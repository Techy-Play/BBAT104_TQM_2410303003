import type { Role } from "@prisma/client";

export interface DemoAccountSpec {
  username: string;
  email: string;
  password: string;
  name: string;
  role: Role;
  department: string;
  landingRoute: string;
  storeCode?: string;
  supplierCode?: string;
  purpose: string;
  isPrimaryDemo: boolean;
}

/**
 * Demonstration-only dummy credentials for academic evaluation (BBAT104 TQM).
 * Six required stakeholder personas plus Purchase Manager & Storekeeper accounts.
 * Must NEVER be exposed in Vercel Production (`VERCEL_ENV === "production"`).
 */
export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    username: "superadmin",
    email: "superadmin@stockflow.demo",
    password: "SuperAdminDemo@2026",
    name: "Platform Super Admin",
    role: "SUPER_ADMIN",
    department: "Platform Governance",
    landingRoute: "/platform",
    purpose: "Create & suspend stores, provision Store Admins, view platform-wide metrics & audit logs",
    isPrimaryDemo: true,
  },
  {
    username: "mega3ac",
    email: "mega3ac@stockflow.demo",
    password: "AdminDemo@2026",
    name: "Aarav Sharma (Store Administrator)",
    role: "ADMIN",
    department: "Store Governance",
    landingRoute: "/",
    storeCode: "SF-MAIN",
    purpose: "Complete store administration for SF-MAIN: users, roles, thresholds, PO approvals & audit logs",
    isPrimaryDemo: true,
  },
  {
    username: "tz_admin",
    email: "admin@techzone.demo",
    password: "TechZoneDemo@2026",
    name: "Riya Mehta (TechZone Store Admin)",
    role: "ADMIN",
    department: "TechZone Electronics",
    landingRoute: "/",
    storeCode: "TZ-001",
    purpose: "Isolated Store Admin for TZ-001 — TechZone Electronics (cannot see SF-MAIN data)",
    isPrimaryDemo: true,
  },
  {
    username: "manager1",
    email: "manager1@stockflow.demo",
    password: "InventoryDemo@2026",
    name: "Priya Verma (Inventory Manager)",
    role: "INVENTORY_MANAGER",
    department: "Inventory Control",
    landingRoute: "/",
    purpose: "Product catalog, stock records, GRN verification, adjustments & reconciliation",
    isPrimaryDemo: true,
  },
  {
    username: "cashier1",
    email: "cashier1@stockflow.demo",
    password: "CashierDemo@2026",
    name: "Kabir Rawat (Billing Cashier)",
    role: "BILLING_CASHIER",
    department: "POS Counter",
    landingRoute: "/pos",
    purpose: "Walk-in & online POS billing, live stock validation & own sales receipts",
    isPrimaryDemo: true,
  },
  {
    username: "auditor1",
    email: "auditor1@stockflow.demo",
    password: "AuditorDemo@2026",
    name: "Meera Nair (TQM Auditor)",
    role: "TQM_AUDITOR",
    department: "Quality & Compliance",
    landingRoute: "/tqm",
    purpose: "Strict read-only inspection of stock movements, audit logs, TQM hub & reports",
    isPrimaryDemo: true,
  },
  {
    username: "client1",
    email: "client1@stockflow.demo",
    password: "ClientDemo@2026",
    name: "Arjun Kapoor (B2B Customer)",
    role: "B2B_CUSTOMER",
    department: "External B2B Client",
    landingRoute: "/customer",
    purpose: "Isolated customer portal: check permitted stock, place orders & view own invoices",
    isPrimaryDemo: true,
  },
  {
    username: "vendor1",
    email: "vendor1@stockflow.demo",
    password: "VendorDemo@2026",
    name: "Vikram Malhotra (Supplier)",
    role: "SUPPLIER",
    department: "Apex Industrial Supplies",
    landingRoute: "/supplier",
    supplierCode: "SUP-APEX",
    purpose: "Isolated supplier portal: view assigned POs & submit dispatch notices only",
    isPrimaryDemo: true,
  },
  {
    username: "purchase1",
    email: "purchase@stockflow.demo",
    password: "PurchaseDemo@2026",
    name: "Rohan Joshi (Purchase Manager)",
    role: "PURCHASE_MANAGER",
    department: "Procurement",
    landingRoute: "/purchases",
    purpose: "Suppliers directory, PR approvals, PO preparation & fulfillment tracking",
    isPrimaryDemo: false,
  },
  {
    username: "storekeeper1",
    email: "storekeeper@stockflow.demo",
    password: "StoreDemo@2026",
    name: "Neha Bisht (Storekeeper)",
    role: "STOREKEEPER",
    department: "Warehouse Floor",
    landingRoute: "/receiving",
    purpose: "Physical GRN receiving, material issues, returns & transfer dispatch/receipt",
    isPrimaryDemo: false,
  },
];

/**
 * Exposes the `/login` demo credentials panel ONLY when explicitly enabled
 * (`ENABLE_DEMO_PANEL="true"`) and never in Vercel Production (`VERCEL_ENV === "production"`).
 */
export function isDemoPanelEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV === "production") {
    return false;
  }
  return env.ENABLE_DEMO_PANEL?.trim().toLowerCase() === "true";
}

/**
 * Controls `/login` rendering of demo accounts:
 * Shown in local development and Vercel Preview unless disabled via ENABLE_DEMO_PANEL="false".
 * NEVER rendered in Vercel Production (`VERCEL_ENV === "production"`).
 */
export function shouldRenderDemoPanel(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV === "production") {
    return false;
  }
  return env.ENABLE_DEMO_PANEL?.trim().toLowerCase() !== "false";
}
