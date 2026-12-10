import { describe, expect, it } from "vitest";
import {
  buildCsvBuffer,
  buildPdfBuffer,
  buildXlsxBuffer,
  sanitizeSpreadsheetCell,
} from "@/lib/export-utils";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { reportQuerySchema, updateFmeaSchema } from "@/lib/validations";
import {
  buildFishboneFromDefects,
  buildParetoFromDefects,
  calculateRpn,
} from "@/server/tqm";

describe("Milestone 6 — Export Security, RBAC & TQM Calculation Unit Tests", () => {
  it("neutralizes spreadsheet formula-injection payloads while preserving legitimate negative numbers", () => {
    expect(sanitizeSpreadsheetCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(sanitizeSpreadsheetCell("+1+1")).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell("-2+3")).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(sanitizeSpreadsheetCell("\t=1+1")).toBe("'\t=1+1");

    expect(sanitizeSpreadsheetCell(-15)).toBe(-15);
    expect(sanitizeSpreadsheetCell("-15.50")).toBe("-15.50");
    expect(sanitizeSpreadsheetCell("Normal SKU-101")).toBe("Normal SKU-101");

    const csv = buildCsvBuffer(["SKU", "Notes"], [["SKU-1", "=HYPERLINK(\"http://evil\")"]]).toString(
      "utf8",
    );
    expect(csv.startsWith("\uFEFFSKU,Notes")).toBe(true);
    expect(csv).toContain("'=HYPERLINK");
  });

  it("generates valid XLSX (PK zip) and PDF (%PDF) export buffers", async () => {
    const xlsx = await buildXlsxBuffer({
      title: "Stock Valuation Report (₹)",
      subtitle: "Live snapshot",
      sheetName: "valuation",
      headers: ["SKU", "Value (₹)", "FormulaTest"],
      rows: [["EL-PROX-101", 12500, "=1+1"]],
    });
    expect(xlsx.subarray(0, 2).toString("utf8")).toBe("PK");
    expect(xlsx.byteLength).toBeGreaterThan(1000);

    const pdf = buildPdfBuffer({
      title: "Stock Valuation Report (₹)",
      subtitle: "Global WAC",
      headers: ["SKU", "Value (₹)"],
      rows: [["EL-PROX-101", "₹12,500"]],
    });
    expect(pdf.subarray(0, 4).toString("utf8")).toBe("%PDF");
    expect(pdf.byteLength).toBeGreaterThan(500);
  });

  it("enforces Decision 1 export permissions (STOREKEEPER view-only, Managers/Admin export)", () => {
    expect(hasPermission("STOREKEEPER", PERMISSIONS.REPORTS_VIEW)).toBe(true);
    expect(hasPermission("STOREKEEPER", PERMISSIONS.REPORTS_EXPORT)).toBe(false);

    expect(hasPermission("ADMIN", PERMISSIONS.REPORTS_EXPORT)).toBe(true);
    expect(hasPermission("INVENTORY_MANAGER", PERMISSIONS.REPORTS_EXPORT)).toBe(true);
    expect(hasPermission("PURCHASE_MANAGER", PERMISSIONS.REPORTS_EXPORT)).toBe(true);
  });

  it("validates FMEA 1-10 bounds and calculates RPN = Severity × Occurrence × Detection", () => {
    expect(calculateRpn(9, 4, 5)).toBe(180);
    expect(
      updateFmeaSchema.safeParse({
        severity: 0,
        occurrence: 5,
        detection: 5,
        pokaYokeControl: "Valid control",
        mitigationAction: "Valid action",
        ownerRole: "ADMIN",
      }).success,
    ).toBe(false);
    expect(
      updateFmeaSchema.safeParse({
        severity: 8,
        occurrence: 11,
        detection: 5,
        pokaYokeControl: "Valid control",
        mitigationAction: "Valid action",
        ownerRole: "ADMIN",
      }).success,
    ).toBe(false);
    expect(
      reportQuerySchema.safeParse({ type: "stock", format: "xlsx" }).success,
    ).toBe(true);
    expect(
      reportQuerySchema.safeParse({ type: "unknown", format: "xlsx" }).success,
    ).toBe(false);
  });

  it("builds Pareto (80/20) and 4M Fishbone strictly from actual DefectLog inputs without fake data", () => {
    expect(buildParetoFromDefects([])).toEqual([]);

    const sampleDefects = [
      {
        id: "1",
        defectCode: "DEF-1",
        title: "Crushed box",
        module: "GRN_RECEIVING",
        rootCauseCategory: "PROCESS" as const,
        severity: "HIGH" as const,
        status: "OPEN" as const,
      },
      {
        id: "2",
        defectCode: "DEF-2",
        title: "Moisture damage",
        module: "GRN_RECEIVING",
        rootCauseCategory: "PROCESS" as const,
        severity: "MEDIUM" as const,
        status: "OPEN" as const,
      },
      {
        id: "3",
        defectCode: "DEF-3",
        title: "Wrong unit label",
        module: "GRN_RECEIVING",
        rootCauseCategory: "PEOPLE" as const,
        severity: "LOW" as const,
        status: "RESOLVED" as const,
      },
      {
        id: "4",
        defectCode: "DEF-4",
        title: "Transit breakage",
        module: "WAREHOUSE_TRANSFER",
        rootCauseCategory: "INFRASTRUCTURE" as const,
        severity: "HIGH" as const,
        status: "OPEN" as const,
      },
    ];

    const pareto = buildParetoFromDefects(sampleDefects);
    expect(pareto).toEqual([
      {
        module: "GRN_RECEIVING",
        count: 3,
        pct: 75,
        cumulativePct: 75,
        isVitalFew: true,
      },
      {
        module: "WAREHOUSE_TRANSFER",
        count: 1,
        pct: 25,
        cumulativePct: 100,
        isVitalFew: true,
      },
    ]);

    const fishbone = buildFishboneFromDefects(sampleDefects);
    expect(fishbone.find((b) => b.category === "PROCESS")?.count).toBe(2);
    expect(fishbone.find((b) => b.category === "PEOPLE")?.count).toBe(1);
    expect(fishbone.find((b) => b.category === "SOFTWARE_CODE")?.count).toBe(0);
    expect(fishbone.find((b) => b.category === "INFRASTRUCTURE")?.count).toBe(1);
  });
});
