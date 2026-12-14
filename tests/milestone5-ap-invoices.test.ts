import { describe, expect, it } from "vitest";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { evaluateThreeWayMatch } from "@/server/ap-invoices";

describe("M5 — 3-Way Invoice Matching Engine & AP RBAC Unit Tests", () => {
  it("marks exact PO + GRN + Invoice quantities and unit costs as MATCHED", () => {
    const result = evaluateThreeWayMatch([
      {
        poItemId: "poi-1",
        productId: "prod-1",
        sku: "EL-PROX-101",
        invoicedQty: 10,
        unitCost: 245.5,
        poOrderedQty: 10,
        poUnitCost: 245.5,
        grnAcceptedQty: 10,
        priorInvoicedQty: 0,
      },
    ]);

    expect(result.matchStatus).toBe("MATCHED");
    expect(result.subTotal).toBe(2455);
    expect(result.lines[0]?.matched).toBe(true);
  });

  it("forces VARIANCE_HOLD when GRN accepted qty is zero, short, cumulatively exceeded, or unit cost mismatches", () => {
    const unreceived = evaluateThreeWayMatch([
      {
        poItemId: "poi-1",
        productId: "prod-1",
        sku: "SKU-A",
        invoicedQty: 5,
        unitCost: 100,
        poOrderedQty: 5,
        poUnitCost: 100,
        grnAcceptedQty: 0,
        priorInvoicedQty: 0,
      },
    ]);
    expect(unreceived.matchStatus).toBe("VARIANCE_HOLD");
    expect(unreceived.varianceSummary).toMatch(/No confirmed GRN/i);

    const cumulativeOverbill = evaluateThreeWayMatch([
      {
        poItemId: "poi-2",
        productId: "prod-2",
        sku: "SKU-B",
        invoicedQty: 4,
        unitCost: 100,
        poOrderedQty: 10,
        poUnitCost: 100,
        grnAcceptedQty: 8,
        priorInvoicedQty: 6,
      },
    ]);
    expect(cumulativeOverbill.matchStatus).toBe("VARIANCE_HOLD");
    expect(cumulativeOverbill.varianceSummary).toMatch(/Cumulative invoiced qty \(10\) exceeds confirmed GRN accepted qty \(8\)/i);

    const priceDelta = evaluateThreeWayMatch([
      {
        poItemId: "poi-3",
        productId: "prod-3",
        sku: "SKU-C",
        invoicedQty: 5,
        unitCost: 105,
        poOrderedQty: 5,
        poUnitCost: 100,
        grnAcceptedQty: 5,
        priorInvoicedQty: 0,
      },
    ]);
    expect(priceDelta.matchStatus).toBe("VARIANCE_HOLD");
    expect(priceDelta.varianceSummary).toMatch(/cost/i);
  });

  it("enforces role permissions cleanly between INVOICE_CREATE and INVOICE_APPROVE", () => {
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.INVOICE_CREATE)).toBe(true);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.INVOICE_APPROVE)).toBe(false);
    expect(hasPermission("ADMIN", PERMISSIONS.INVOICE_CREATE)).toBe(true);
    expect(hasPermission("ADMIN", PERMISSIONS.INVOICE_APPROVE)).toBe(true);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.INVOICE_CREATE)).toBe(false);
    expect(hasPermission("BILLING_CASHIER", PERMISSIONS.INVOICE_CREATE)).toBe(false);
    expect(hasPermission("SUPER_ADMIN", PERMISSIONS.INVOICE_APPROVE)).toBe(false);
  });
});
