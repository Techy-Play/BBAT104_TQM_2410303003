import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export type CellValue = string | number | boolean | null | undefined;

const FORMULA_PREFIX_RE = /^[\t\r]*[=+\-@\t\r]/;
const PURE_SIGNED_NUMBER_RE = /^-\d+(\.\d+)?$/;

/**
 * Protects CSV and XLSX exports against spreadsheet formula injection (OWASP).
 * Preserves numeric values when passed as JS numbers or pure negative numeric literals,
 * while neutralizing strings starting with =, +, -, @, tab, or CR.
 */
export function sanitizeSpreadsheetCell(value: CellValue): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : "";
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }

  const str = String(value);
  if (!str) return "";

  if (FORMULA_PREFIX_RE.test(str) && !PURE_SIGNED_NUMBER_RE.test(str.trim())) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(raw: string | number): string {
  const s = String(raw);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvBuffer(headers: string[], rows: CellValue[][]): Buffer {
  const headerLine = headers.map((h) => escapeCsvField(sanitizeSpreadsheetCell(h))).join(",");
  const dataLines = rows.map((row) =>
    row.map((cell) => escapeCsvField(sanitizeSpreadsheetCell(cell))).join(","),
  );
  // Prepend UTF-8 BOM so Excel renders currency symbols (e.g. ₹) cleanly
  const content = "\uFEFF" + [headerLine, ...dataLines].join("\r\n");
  return Buffer.from(content, "utf8");
}

export async function buildXlsxBuffer(input: {
  title: string;
  subtitle?: string;
  sheetName: string;
  headers: string[];
  rows: CellValue[][];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "StockFlow TQM Q13 Inventory";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(input.sheetName.slice(0, 31));
  sheet.addRow([sanitizeSpreadsheetCell(input.title)]);
  sheet.getRow(1).font = { bold: true, size: 13 };

  if (input.subtitle) {
    sheet.addRow([sanitizeSpreadsheetCell(input.subtitle)]);
    sheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF475569" } };
  }

  sheet.addRow([]);
  const headerRow = sheet.addRow(input.headers.map((h) => sanitizeSpreadsheetCell(h)));
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E40AF" },
  };

  for (const row of input.rows) {
    sheet.addRow(row.map((cell) => sanitizeSpreadsheetCell(cell)));
  }

  sheet.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
      if (rowNum <= 2) return;
      const len = String(cell.value ?? "").length;
      if (len + 3 > maxLen) maxLen = Math.min(len + 3, 44);
    });
    col.width = maxLen;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function pdfSafeText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  // Standard PDF Helvetica fonts do not include the ₹ glyph cleanly; map to INR
  return String(value).replace(/₹/g, "INR ");
}

export function buildPdfBuffer(input: {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: CellValue[][];
}): Buffer {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(14);
  doc.text(pdfSafeText(input.title), 40, 42);

  if (input.subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(pdfSafeText(input.subtitle), 40, 58);
  }

  autoTable(doc, {
    startY: input.subtitle ? 72 : 56,
    head: [input.headers.map((h) => pdfSafeText(h))],
    body: input.rows.map((r) => r.map((c) => pdfSafeText(c))),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
  });

  const arrayBuffer = doc.output("arraybuffer");
  return Buffer.from(arrayBuffer);
}
