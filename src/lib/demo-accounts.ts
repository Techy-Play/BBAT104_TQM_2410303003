import type { Role } from "@prisma/client";

export interface DemoAccountSpec {
  email: string;
  password: string;
  name: string;
  role: Role;
  purpose: string;
}

/**
 * Demonstration-only dummy credentials for academic evaluation (BBAT104 TQM).
 * Do not use these credentials in production deployments.
 */
export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    email: "admin@stockflow.demo",
    password: "AdminDemo@2026",
    name: "Aarav Sharma (Demo Admin)",
    role: "ADMIN",
    purpose: "Users, RBAC, threshold settings, PO approvals & audit logs",
  },
  {
    email: "inventory@stockflow.demo",
    password: "InventoryDemo@2026",
    name: "Priya Verma (Demo Inventory Manager)",
    role: "INVENTORY_MANAGER",
    purpose: "Products, adjustment/transfer approvals & GRN verification",
  },
  {
    email: "purchase@stockflow.demo",
    password: "PurchaseDemo@2026",
    name: "Rohan Joshi (Demo Purchase Manager)",
    role: "PURCHASE_MANAGER",
    purpose: "Suppliers, PR approvals & purchase order preparation",
  },
  {
    email: "storekeeper@stockflow.demo",
    password: "StoreDemo@2026",
    name: "Neha Bisht (Demo Storekeeper)",
    role: "STOREKEEPER",
    purpose: "Physical GRN receiving, material issues, returns & transfers",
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
 * Controls /login rendering of the 4 academic demo accounts:
 * - Hard-blocked in Vercel Production (`VERCEL_ENV === "production"`).
 * - Enabled by default in Vercel Preview and local evaluation unless explicitly disabled (`ENABLE_DEMO_PANEL="false"`).
 */
export function shouldRenderDemoPanel(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV === "production") {
    return false;
  }
  if (env.ENABLE_DEMO_PANEL?.trim().toLowerCase() === "false") {
    return false;
  }
  return (
    env.VERCEL_ENV === "preview" ||
    env.NODE_ENV !== "production" ||
    isDemoPanelEnabled(env)
  );
}
