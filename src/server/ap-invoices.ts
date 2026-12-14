import { Prisma, type ApPaymentStatus, type InvoiceMatchStatus, type Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertNotSelfApproval, ForbiddenError } from "@/lib/rbac";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyRoles, notifyUsersByIds } from "@/server/notifications";
import {
  DomainConflictError,
  DuplicateIdempotencyError,
  generateDocumentNumber,
} from "@/server/stock-engine";

export interface ThreeWayMatchLineInput {
  poItemId: string;
  productId: string;
  sku: string;
  invoicedQty: number;
  unitCost: number;
  poOrderedQty: number;
  poUnitCost: number;
  grnAcceptedQty: number;
  priorInvoicedQty: number;
}

export interface ThreeWayMatchLineResult {
  poItemId: string;
  matched: boolean;
  lineTotal: number;
  lineMatchNote: string;
  issues: string[];
}

export interface ThreeWayMatchEvaluation {
  matchStatus: Extract<InvoiceMatchStatus, "MATCHED" | "VARIANCE_HOLD">;
  subTotal: number;
  varianceSummary: string;
  lines: ThreeWayMatchLineResult[];
}

const COST_TOLERANCE = 0.01;

/**
 * Pure 3-way match comparator across PO (ordered qty & unit cost),
 * cumulative GRN accepted qty, and Supplier Invoice qty & unit cost.
 * Any discrepancy automatically forces VARIANCE_HOLD and is never auto-approved.
 */
export function evaluateThreeWayMatch(
  lines: ThreeWayMatchLineInput[],
): ThreeWayMatchEvaluation {
  const results: ThreeWayMatchLineResult[] = [];
  const allIssues: string[] = [];
  let subTotal = 0;

  for (const line of lines) {
    const issues: string[] = [];
    const totalBilledAfterThis = line.priorInvoicedQty + line.invoicedQty;
    const lineTotal = Math.round(line.invoicedQty * line.unitCost * 100) / 100;
    subTotal += lineTotal;

    if (line.grnAcceptedQty <= 0) {
      issues.push(
        `${line.sku}: No confirmed GRN accepted stock recorded (0 received vs ${line.invoicedQty} invoiced).`,
      );
    } else if (totalBilledAfterThis > line.grnAcceptedQty) {
      issues.push(
        `${line.sku}: Cumulative invoiced qty (${totalBilledAfterThis}) exceeds confirmed GRN accepted qty (${line.grnAcceptedQty}).`,
      );
    }

    if (totalBilledAfterThis > line.poOrderedQty) {
      issues.push(
        `${line.sku}: Cumulative invoiced qty (${totalBilledAfterThis}) exceeds PO ordered qty (${line.poOrderedQty}).`,
      );
    }

    const costDelta = Math.abs(line.unitCost - line.poUnitCost);
    if (costDelta > COST_TOLERANCE) {
      issues.push(
        `${line.sku}: Invoice unit cost (${line.unitCost.toFixed(2)}) differs from PO cost (${line.poUnitCost.toFixed(2)}).`,
      );
    }

    const matched = issues.length === 0;
    const lineMatchNote = matched
      ? "Matched 3-way (PO + GRN + Invoice)"
      : issues.join(" ");

    results.push({
      poItemId: line.poItemId,
      matched,
      lineTotal,
      lineMatchNote,
      issues,
    });
    allIssues.push(...issues);
  }

  const roundedSubTotal = Math.round(subTotal * 100) / 100;
  if (allIssues.length === 0) {
    return {
      matchStatus: "MATCHED",
      subTotal: roundedSubTotal,
      varianceSummary: "All invoice quantities and unit costs match PO & confirmed GRN.",
      lines: results,
    };
  }

  return {
    matchStatus: "VARIANCE_HOLD",
    subTotal: roundedSubTotal,
    varianceSummary: allIssues.join(" | "),
    lines: results,
  };
}

export async function recordSupplierInvoiceOp(
  actor: { id: string; role: Role; storeId?: string | null },
  input: {
    poId: string;
    grnId?: string | null;
    vendorInvoiceNumber: string;
    invoiceDate: string;
    dueDate?: string | null;
    taxAmount: number;
    notes?: string | null;
    idempotencyKey: string;
    items: Array<{ poItemId: string; invoicedQty: number; unitCost: number }>;
  },
) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: input.poId },
    include: {
      supplier: { select: { id: true, code: true, name: true } },
      items: {
        include: {
          product: { select: { id: true, sku: true, name: true, unit: true } },
        },
      },
    },
  });

  if (!po) {
    throw new DomainConflictError("Referenced Purchase Order was not found.");
  }
  if (actor.storeId && po.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store Purchase Order invoice recording is denied.");
  }
  if (!["APPROVED", "PARTIALLY_RECEIVED", "RECEIVED"].includes(po.status)) {
    throw new DomainConflictError(
      `PO ${po.poNumber} must be APPROVED or received before recording a supplier invoice (current status: ${po.status}).`,
    );
  }

  const existingIdem = await prisma.supplierInvoice.findUnique({
    where: { storeId_idempotencyKey: { storeId: po.storeId, idempotencyKey: input.idempotencyKey } },
    select: { id: true, invoiceNumber: true },
  });
  if (existingIdem) {
    throw new DuplicateIdempotencyError(
      `Duplicate invoice submission prevented: ${existingIdem.invoiceNumber} already exists.`,
      existingIdem.id,
      existingIdem.invoiceNumber,
    );
  }

  const normalizedVendorInv = input.vendorInvoiceNumber.trim();
  const duplicateVendorInv = await prisma.supplierInvoice.findUnique({
    where: {
      storeId_supplierId_vendorInvoiceNumber: {
        storeId: po.storeId,
        supplierId: po.supplierId,
        vendorInvoiceNumber: normalizedVendorInv,
      },
    },
    select: { id: true, invoiceNumber: true },
  });
  if (duplicateVendorInv) {
    throw new DomainConflictError(
      `Vendor invoice "${normalizedVendorInv}" is already recorded as ${duplicateVendorInv.invoiceNumber}.`,
    );
  }

  if (input.grnId) {
    const grn = await prisma.goodsReceipt.findUnique({
      where: { id: input.grnId },
      select: { id: true, poId: true, storeId: true },
    });
    if (!grn || grn.storeId !== po.storeId || grn.poId !== po.id) {
      throw new ForbiddenError("Selected GRN does not belong to this PO and store.");
    }
  }

  const invoiceDate = new Date(input.invoiceDate);
  if (Number.isNaN(invoiceDate.getTime())) {
    throw new DomainConflictError("Invalid invoice date provided.");
  }
  const dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (dueDate && Number.isNaN(dueDate.getTime())) {
    throw new DomainConflictError("Invalid invoice due date provided.");
  }

  const poItemMap = new Map(po.items.map((item) => [item.id, item]));
  const uniqueLineIds = new Set(input.items.map((i) => i.poItemId));
  if (uniqueLineIds.size !== input.items.length) {
    throw new DomainConflictError("Duplicate PO lines on the same supplier invoice are not allowed.");
  }

  const priorItems = await prisma.supplierInvoiceItem.findMany({
    where: {
      poItemId: { in: Array.from(uniqueLineIds) },
      invoice: {
        storeId: po.storeId,
        matchStatus: { not: "REJECTED" },
      },
    },
    select: { poItemId: true, invoicedQty: true },
  });
  const priorQtyByPoItem = new Map<string, number>();
  for (const row of priorItems) {
    priorQtyByPoItem.set(row.poItemId, (priorQtyByPoItem.get(row.poItemId) ?? 0) + row.invoicedQty);
  }

  const matchInputs: ThreeWayMatchLineInput[] = input.items.map((line) => {
    const poItem = poItemMap.get(line.poItemId);
    if (!poItem) {
      throw new DomainConflictError(`PO item ${line.poItemId} does not belong to ${po.poNumber}.`);
    }
    return {
      poItemId: poItem.id,
      productId: poItem.productId,
      sku: poItem.product.sku,
      invoicedQty: line.invoicedQty,
      unitCost: line.unitCost,
      poOrderedQty: poItem.orderedQty,
      poUnitCost: Number(poItem.unitCost),
      grnAcceptedQty: poItem.receivedAcceptedQty,
      priorInvoicedQty: priorQtyByPoItem.get(poItem.id) ?? 0,
    };
  });

  const evaluation = evaluateThreeWayMatch(matchInputs);
  const taxAmount = Math.round(input.taxAmount * 100) / 100;
  const totalAmount = Math.round((evaluation.subTotal + taxAmount) * 100) / 100;

  try {
    const created = await runReliableTransaction(async (tx) => {
      const invoiceNumber = generateDocumentNumber("INV");
      const invoice = await tx.supplierInvoice.create({
        data: {
          storeId: po.storeId,
          invoiceNumber,
          vendorInvoiceNumber: normalizedVendorInv,
          poId: po.id,
          supplierId: po.supplierId,
          grnId: input.grnId || null,
          idempotencyKey: input.idempotencyKey,
          invoiceDate,
          dueDate,
          subTotal: evaluation.subTotal,
          taxAmount,
          totalAmount,
          paidAmount: 0,
          matchStatus: evaluation.matchStatus,
          paymentStatus: "UNPAID",
          varianceSummary: evaluation.varianceSummary,
          notes: input.notes?.trim() || null,
          recordedById: actor.id,
          items: {
            create: matchInputs.map((m, idx) => {
              const resLine = evaluation.lines[idx]!;
              return {
                poItemId: m.poItemId,
                productId: m.productId,
                invoicedQty: m.invoicedQty,
                unitCost: m.unitCost,
                lineTotal: resLine.lineTotal,
                poOrderedQty: m.poOrderedQty,
                grnAcceptedQty: m.grnAcceptedQty,
                poUnitCost: m.poUnitCost,
                lineMatchNote: resLine.lineMatchNote,
              };
            }),
          },
        },
        include: {
          po: { select: { id: true, poNumber: true, totalAmount: true } },
          supplier: { select: { id: true, code: true, name: true } },
          grn: { select: { id: true, grnNumber: true } },
          recordedBy: { select: { id: true, name: true, role: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          storeId: po.storeId,
          entityType: "SupplierInvoice",
          entityId: invoice.id,
          action: "SUPPLIER_INVOICE_RECORDED",
          actorId: actor.id,
          reason: `${invoice.invoiceNumber} (${normalizedVendorInv}) vs ${po.poNumber}: ${evaluation.matchStatus} — ${evaluation.varianceSummary}`,
        },
      });

      return invoice;
    });

    if (created.matchStatus === "VARIANCE_HOLD") {
      await notifyRoles(["ADMIN"], {
        storeId: po.storeId,
        category: "PURCHASING",
        title: "Supplier Invoice 3-Way Variance Hold",
        message: `Invoice ${created.invoiceNumber} (${po.poNumber}) failed 3-way match and requires Admin verification.`,
        href: "/purchases",
        entityType: "SupplierInvoice",
        entityId: created.id,
        eventKey: `inv-variance:${created.id}`,
      });
    } else {
      await notifyRoles(["ADMIN", "PURCHASE_MANAGER"], {
        storeId: po.storeId,
        category: "PURCHASING",
        title: "Supplier Invoice 3-Way Matched",
        message: `Invoice ${created.invoiceNumber} (${po.poNumber}) passed 3-way match and is ready for AP payment.`,
        href: "/purchases",
        entityType: "SupplierInvoice",
        entityId: created.id,
        eventKey: `inv-matched:${created.id}`,
      });
    }

    return created;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new DomainConflictError(
        `Duplicate supplier invoice or idempotency key for "${normalizedVendorInv}".`,
      );
    }
    throw err;
  }
}

export async function resolveSupplierInvoiceOp(
  actor: { id: string; role: Role; storeId?: string | null },
  invoiceId: string,
  input: { decision: "APPROVE" | "REJECT"; reason: string },
) {
  const existing = await prisma.supplierInvoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      storeId: true,
      invoiceNumber: true,
      vendorInvoiceNumber: true,
      matchStatus: true,
      recordedById: true,
    },
  });

  if (!existing) {
    throw new DomainConflictError("Supplier invoice not found.");
  }
  if (actor.storeId && existing.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store supplier invoice verification denied.");
  }

  assertNotSelfApproval(existing.recordedById, actor.id);

  if (existing.matchStatus !== "VARIANCE_HOLD") {
    throw new DomainConflictError(
      `Only VARIANCE_HOLD invoices can be approved or rejected (current status: ${existing.matchStatus}).`,
    );
  }

  const nextStatus: InvoiceMatchStatus =
    input.decision === "APPROVE" ? "APPROVED_WITH_VARIANCE" : "REJECTED";
  const nextPaymentStatus: ApPaymentStatus =
    input.decision === "REJECT" ? "CANCELLED" : "UNPAID";

  const updated = await runReliableTransaction(async (tx) => {
    const inv = await tx.supplierInvoice.update({
      where: { id: invoiceId },
      data: {
        matchStatus: nextStatus,
        paymentStatus: nextPaymentStatus,
        approvedById: actor.id,
        approvedAt: new Date(),
        rejectionReason: input.decision === "REJECT" ? input.reason : null,
        notes: input.decision === "APPROVE" ? `Variance approved: ${input.reason}` : undefined,
      },
      include: {
        po: { select: { id: true, poNumber: true } },
        supplier: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        storeId: existing.storeId,
        entityType: "SupplierInvoice",
        entityId: inv.id,
        action:
          input.decision === "APPROVE"
            ? "SUPPLIER_INVOICE_VARIANCE_APPROVED"
            : "SUPPLIER_INVOICE_REJECTED",
        actorId: actor.id,
        reason: `${inv.invoiceNumber} (${inv.vendorInvoiceNumber}): ${input.reason}`,
      },
    });

    return inv;
  });

  await notifyUsersByIds([existing.recordedById], {
    storeId: existing.storeId,
    category: "PURCHASING",
    title:
      input.decision === "APPROVE"
        ? "Invoice Variance Approved"
        : "Supplier Invoice Rejected",
    message:
      input.decision === "APPROVE"
        ? `Invoice ${updated.invoiceNumber} variance was approved and cleared for AP payment.`
        : `Invoice ${updated.invoiceNumber} was rejected: ${input.reason}`,
    href: "/purchases",
    entityType: "SupplierInvoice",
    entityId: updated.id,
    eventKey: `inv-resolved:${updated.id}:${nextStatus}`,
  });

  return updated;
}

export async function recordInvoicePaymentOp(
  actor: { id: string; role: Role; storeId?: string | null },
  invoiceId: string,
  input: { paymentAmount: number; paymentReference: string },
) {
  const existing = await prisma.supplierInvoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      storeId: true,
      invoiceNumber: true,
      matchStatus: true,
      paymentStatus: true,
      totalAmount: true,
      paidAmount: true,
      recordedById: true,
    },
  });

  if (!existing) {
    throw new DomainConflictError("Supplier invoice not found.");
  }
  if (actor.storeId && existing.storeId !== actor.storeId) {
    throw new ForbiddenError("Cross-store invoice payment update denied.");
  }
  if (existing.matchStatus !== "MATCHED" && existing.matchStatus !== "APPROVED_WITH_VARIANCE") {
    throw new DomainConflictError(
      `Cannot pay invoice ${existing.invoiceNumber} while match status is ${existing.matchStatus}. Resolve 3-way variance first.`,
    );
  }
  if (existing.paymentStatus === "PAID" || existing.paymentStatus === "CANCELLED") {
    throw new DomainConflictError(
      `Invoice ${existing.invoiceNumber} is already ${existing.paymentStatus}.`,
    );
  }

  const totalAmount = Number(existing.totalAmount);
  const currentPaid = Number(existing.paidAmount);
  const newPaid = Math.round((currentPaid + input.paymentAmount) * 100) / 100;
  if (newPaid > totalAmount + 0.01) {
    throw new DomainConflictError(
      `Payment exceeds remaining balance (${(totalAmount - currentPaid).toFixed(2)}).`,
    );
  }

  const fullyPaid = newPaid >= totalAmount - 0.01;
  const nextPaymentStatus: ApPaymentStatus = fullyPaid ? "PAID" : "PARTIALLY_PAID";

  const updated = await runReliableTransaction(async (tx) => {
    const inv = await tx.supplierInvoice.update({
      where: { id: invoiceId },
      data: {
        paidAmount: Math.min(newPaid, totalAmount),
        paymentStatus: nextPaymentStatus,
        paidAt: fullyPaid ? new Date() : null,
      },
      include: {
        po: { select: { id: true, poNumber: true } },
        supplier: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        storeId: existing.storeId,
        entityType: "SupplierInvoice",
        entityId: inv.id,
        action: "SUPPLIER_INVOICE_PAYMENT_RECORDED",
        actorId: actor.id,
        reason: `Paid ${input.paymentAmount.toFixed(2)} on ${inv.invoiceNumber} (Ref: ${input.paymentReference}); status=${nextPaymentStatus}`,
      },
    });

    return inv;
  });

  await notifyUsersByIds([existing.recordedById], {
    storeId: existing.storeId,
    category: "PURCHASING",
    title: fullyPaid ? "Supplier Invoice Settled (PAID)" : "Partial AP Payment Recorded",
    message: `Payment of ${input.paymentAmount.toFixed(2)} (${input.paymentReference}) recorded for ${updated.invoiceNumber}.`,
    href: "/purchases",
    entityType: "SupplierInvoice",
    entityId: updated.id,
    eventKey: `inv-paid:${updated.id}:${nextPaymentStatus}:${newPaid.toFixed(2)}`,
  });

  return updated;
}

export async function listStoreInvoices(
  storeId: string | null,
  filters?: { matchStatus?: string | null; paymentStatus?: string | null; poId?: string | null },
) {
  const rows = await prisma.supplierInvoice.findMany({
    where: {
      ...(storeId ? { storeId } : {}),
      ...(filters?.matchStatus && filters.matchStatus !== "ALL"
        ? { matchStatus: filters.matchStatus as InvoiceMatchStatus }
        : {}),
      ...(filters?.paymentStatus && filters.paymentStatus !== "ALL"
        ? { paymentStatus: filters.paymentStatus as ApPaymentStatus }
        : {}),
      ...(filters?.poId ? { poId: filters.poId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 60,
    include: {
      po: { select: { id: true, poNumber: true, totalAmount: true, status: true } },
      supplier: { select: { id: true, code: true, name: true } },
      grn: { select: { id: true, grnNumber: true } },
      recordedBy: { select: { id: true, name: true, role: true } },
      approvedBy: { select: { id: true, name: true, role: true } },
      items: {
        include: {
          product: { select: { id: true, sku: true, name: true, unit: true } },
        },
      },
    },
  });

  return rows.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    vendorInvoiceNumber: inv.vendorInvoiceNumber,
    invoiceDate: inv.invoiceDate.toISOString(),
    dueDate: inv.dueDate?.toISOString() ?? null,
    subTotal: Number(inv.subTotal),
    taxAmount: Number(inv.taxAmount),
    totalAmount: Number(inv.totalAmount),
    paidAmount: Number(inv.paidAmount),
    matchStatus: inv.matchStatus,
    paymentStatus: inv.paymentStatus,
    varianceSummary: inv.varianceSummary,
    notes: inv.notes,
    rejectionReason: inv.rejectionReason,
    approvedAt: inv.approvedAt?.toISOString() ?? null,
    paidAt: inv.paidAt?.toISOString() ?? null,
    createdAt: inv.createdAt.toISOString(),
    po: {
      id: inv.po.id,
      poNumber: inv.po.poNumber,
      status: inv.po.status,
      totalAmount: Number(inv.po.totalAmount),
    },
    supplier: inv.supplier,
    grn: inv.grn,
    recordedBy: inv.recordedBy,
    approvedBy: inv.approvedBy,
    items: inv.items.map((it) => ({
      id: it.id,
      poItemId: it.poItemId,
      productId: it.productId,
      invoicedQty: it.invoicedQty,
      unitCost: Number(it.unitCost),
      lineTotal: Number(it.lineTotal),
      poOrderedQty: it.poOrderedQty,
      grnAcceptedQty: it.grnAcceptedQty,
      poUnitCost: Number(it.poUnitCost),
      lineMatchNote: it.lineMatchNote,
      product: it.product,
    })),
  }));
}
