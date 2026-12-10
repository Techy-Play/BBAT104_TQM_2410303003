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
