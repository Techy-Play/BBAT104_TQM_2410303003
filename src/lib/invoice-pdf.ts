export interface InvoicePdfInput {
  documentLabel: string;
  invoiceNumber: string;
  referenceNumber: string;
  issuedAt: string;
  partyTitle: string;
  partyName: string;
  partyDetail?: string | null;
  warehouseLabel: string;
  paymentLabel: string;
  statusLabel?: string;
  currencySymbol: string;
  taxRate?: number;
  subtotalAmount?: number;
  taxAmount?: number;
  totalAmount: number;
  items: Array<{
    sku: string;
    name: string;
    unit: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  footerNote?: string;
}

function pdfCurrency(symbol: string, value: number): string {
  const safeSym = symbol === "₹" ? "INR " : `${symbol} `;
  return `${safeSym}${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function downloadDocumentPdf(input: InvoicePdfInput): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });

  doc.setFontSize(16);
  doc.setTextColor(17, 24, 39);
  doc.text(`StockFlow — ${input.documentLabel}`, 40, 46);

  doc.setFontSize(9.5);
  doc.setTextColor(80);
  doc.text(`Invoice #: ${input.invoiceNumber}`, 40, 66);
  doc.text(`Reference #: ${input.referenceNumber}`, 40, 80);
  doc.text(`Issued: ${input.issuedAt}`, 40, 94);
  doc.text(`Warehouse: ${input.warehouseLabel}`, 40, 108);

  doc.text(`${input.partyTitle}: ${input.partyName}`, 320, 66);
  if (input.partyDetail) {
    doc.text(`Contact: ${input.partyDetail}`, 320, 80);
  }
  doc.text(`Payment: ${input.paymentLabel}`, 320, 94);
  if (input.statusLabel) {
    doc.text(`Status: ${input.statusLabel}`, 320, 108);
  }

  autoTable(doc, {
    startY: 128,
    head: [["SKU", "Product", "Unit", "Qty", "Unit Price", "Line Total"]],
    body: input.items.map((it) => [
      it.sku,
      it.name.replace(/₹/g, "INR "),
      it.unit,
      it.qty,
      pdfCurrency(input.currencySymbol, it.unitPrice),
      pdfCurrency(input.currencySymbol, it.lineTotal),
    ]),
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40 },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 300;
  let y = finalY + 24;

  doc.setFontSize(10);
  doc.setTextColor(40);
  if (input.subtotalAmount !== undefined && (input.taxRate ?? 0) > 0) {
    doc.text(`Subtotal: ${pdfCurrency(input.currencySymbol, input.subtotalAmount)}`, 360, y);
    y += 16;
    doc.text(
      `Tax (${input.taxRate}%): ${pdfCurrency(input.currencySymbol, input.taxAmount ?? 0)}`,
      360,
      y,
    );
    y += 18;
  }

  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  doc.text(`Grand Total: ${pdfCurrency(input.currencySymbol, input.totalAmount)}`, 360, y);

  if (input.footerNote) {
    doc.setFontSize(8.5);
    doc.setTextColor(100);
    doc.text(input.footerNote, 40, y + 32);
  }

  doc.save(`${input.invoiceNumber}.pdf`);
}
