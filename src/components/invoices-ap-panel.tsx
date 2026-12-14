"use client";

import type { ApPaymentStatus, InvoiceMatchStatus, Role } from "@prisma/client";
import { Check, CreditCard, FileSpreadsheet, Receipt, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { RejectReasonDialog } from "@/components/reject-reason-dialog";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import type { PoRow } from "@/components/purchases-workspace";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";

export interface SupplierInvoiceRow {
  id: string;
  invoiceNumber: string;
  vendorInvoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  subTotal: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  matchStatus: InvoiceMatchStatus;
  paymentStatus: ApPaymentStatus;
  varianceSummary: string | null;
  notes: string | null;
  rejectionReason: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  po: {
    id: string;
    poNumber: string;
    status: string;
    totalAmount: number;
  };
  supplier: { id: string; code: string; name: string };
  grn: { id: string; grnNumber: string } | null;
  recordedBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
  items: Array<{
    id: string;
    poItemId: string;
    productId: string;
    invoicedQty: number;
    unitCost: number;
    lineTotal: number;
    poOrderedQty: number;
    grnAcceptedQty: number;
    poUnitCost: number;
    lineMatchNote: string | null;
    product: { id: string; sku: string; name: string; unit: string };
  }>;
}

function makeInvKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `inv-${crypto.randomUUID()}`;
  }
  return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function InvoicesApPanel({
  currentUserId,
  userRole,
  permissions,
  currencySymbol,
  pos,
  invoices,
  onReload,
}: {
  currentUserId: string;
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  pos: PoRow[];
  invoices: SupplierInvoiceRow[];
  onReload: () => Promise<void>;
}) {
  const { pushToast } = useAppUi();
  const canCreateInvoice = hasPermission(userRole, PERMISSIONS.INVOICE_CREATE, permissions);
  const canApproveInvoice = hasPermission(userRole, PERMISSIONS.INVOICE_APPROVE, permissions);

  const invoiceablePos = useMemo(
    () =>
      pos.filter((p) =>
        ["APPROVED", "PARTIALLY_RECEIVED", "RECEIVED"].includes(p.status),
      ),
    [pos],
  );

  const [selectedPoId, setSelectedPoId] = useState(invoiceablePos[0]?.id ?? "");
  const selectedPo = useMemo(
    () => invoiceablePos.find((p) => p.id === selectedPoId) ?? invoiceablePos[0] ?? null,
    [invoiceablePos, selectedPoId],
  );

  const [lineEdits, setLineEdits] = useState<
    Record<string, { qty: string; unitCost: string }>
  >({});
  const [vendorInvoiceNumber, setVendorInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [taxAmount, setTaxAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeInvKey());
  const [submitting, setSubmitting] = useState(false);

  const [matchFilter, setMatchFilter] = useState<string>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [resolveTarget, setResolveTarget] = useState<{
    id: string;
    invoiceNumber: string;
    decision: "APPROVE" | "REJECT";
  } | null>(null);
  const [payTarget, setPayTarget] = useState<SupplierInvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");

  function getLineQty(poItem: PoRow["items"][number]): number {
    const edited = lineEdits[poItem.id]?.qty;
    if (edited !== undefined) return Math.max(0, Number(edited) || 0);
    return poItem.receivedAcceptedQty > 0 ? poItem.receivedAcceptedQty : poItem.orderedQty;
  }

  function getLineCost(poItem: PoRow["items"][number]): number {
    const edited = lineEdits[poItem.id]?.unitCost;
    if (edited !== undefined) return Math.max(0, Number(edited) || 0);
    return poItem.unitCost;
  }

  const previewSummary = useMemo(() => {
    if (!selectedPo) return { willMatch: false, subTotal: 0 };
    let subTotal = 0;
    let willMatch = true;
    for (const item of selectedPo.items) {
      const qty = getLineQty(item);
      const cost = getLineCost(item);
      subTotal += qty * cost;
      if (
        qty <= 0 ||
        item.receivedAcceptedQty <= 0 ||
        qty > item.receivedAcceptedQty ||
        qty > item.orderedQty ||
        Math.abs(cost - item.unitCost) > 0.01
      ) {
        willMatch = false;
      }
    }
    return { willMatch, subTotal: Math.round(subTotal * 100) / 100 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPo, lineEdits]);

  const filteredInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          (matchFilter === "ALL" || inv.matchStatus === matchFilter) &&
          (paymentFilter === "ALL" || inv.paymentStatus === paymentFilter),
      ),
    [invoices, matchFilter, paymentFilter],
  );

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPo) return;
    setSubmitting(true);
    try {
      const items = selectedPo.items.map((item) => ({
        poItemId: item.id,
        invoicedQty: getLineQty(item),
        unitCost: getLineCost(item),
      }));

      const res = await fetch("/api/purchases/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poId: selectedPo.id,
          vendorInvoiceNumber,
          invoiceDate,
          dueDate: dueDate || null,
          taxAmount: Number(taxAmount) || 0,
          notes,
          idempotencyKey,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Invoice recording failed", message: data.error });
        return;
      }
      pushToast({
        type: data.matchStatus === "MATCHED" ? "success" : "info",
        title:
          data.matchStatus === "MATCHED"
            ? "3-Way Match Passed"
            : "3-Way Variance Hold Triggered",
        message: `${data.invoice.invoiceNumber} saved as ${data.matchStatus}.`,
      });
      setVendorInvoiceNumber("");
      setNotes("");
      setTaxAmount("0");
      setLineEdits({});
      setIdempotencyKey(makeInvKey());
      await onReload();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not record invoice." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResolveInvoice(
    id: string,
    decision: "APPROVE" | "REJECT",
    reason: string,
  ): Promise<string | null> {
    setBusyId(id);
    try {
      const res = await fetch(`/api/purchases/invoices/${id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.details?.reason?.[0] ?? data.error ?? "Failed to update invoice.";
        pushToast({ type: "error", title: "Invoice verification denied", message: msg });
        return msg;
      }
      pushToast({
        type: "success",
        title: decision === "APPROVE" ? "Variance Approved" : "Invoice Rejected",
        message: data.invoice.invoiceNumber,
      });
      await onReload();
      return null;
    } catch {
      return "Network error while resolving invoice.";
    } finally {
      setBusyId(null);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setBusyId(payTarget.id);
    try {
      const res = await fetch(`/api/purchases/invoices/${payTarget.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentAmount: Number(payAmount),
          paymentReference: payRef,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Payment blocked", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "AP Payment Recorded",
        message: `${data.invoice.invoiceNumber} — ${data.invoice.paymentStatus}`,
      });
      setPayTarget(null);
      setPayAmount("");
      setPayRef("");
      await onReload();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to record payment." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {canCreateInvoice && (
        <form
          onSubmit={handleCreateInvoice}
          className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
        >
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[var(--foreground)]" />
            <h2 className="text-sm font-semibold">Record Supplier Invoice (3-Way Match)</h2>
          </div>

          {invoiceablePos.length === 0 ? (
            <p className="rounded border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-[#292929] dark:bg-[#111111] dark:text-[#A3A3A3]">
              No approved or received Purchase Orders available for invoicing yet.
            </p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium">Purchase Order *</label>
                <select
                  value={selectedPo?.id ?? ""}
                  onChange={(e) => {
                    setSelectedPoId(e.target.value);
                    setLineEdits({});
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {invoiceablePos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.supplier.name} ({po.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium">Vendor Invoice # *</label>
                  <input
                    required
                    value={vendorInvoiceNumber}
                    onChange={(e) => setVendorInvoiceNumber(e.target.value)}
                    placeholder="e.g. VINV-2026-0091"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Tax ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium">Invoice Date *</label>
                  <input
                    type="date"
                    required
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>

              {selectedPo && (
                <div className="space-y-2 rounded-md border border-zinc-200 p-3 dark:border-[#292929]">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    PO + GRN + Invoice Line Comparison
                  </p>
                  {selectedPo.items.map((item) => (
                    <div
                      key={item.id}
                      className="space-y-1 border-b border-zinc-100 pb-2 last:border-b-0 last:pb-0 dark:border-[#242424]"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">
                          {item.product.sku} — {item.product.name}
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          PO: {item.orderedQty} | GRN Accepted: {item.receivedAcceptedQty}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-zinc-500">Invoiced Qty</label>
                          <input
                            type="number"
                            min="1"
                            value={getLineQty(item)}
                            onChange={(e) =>
                              setLineEdits((prev) => ({
                                ...prev,
                                [item.id]: {
                                  qty: e.target.value,
                                  unitCost: prev[item.id]?.unitCost ?? String(item.unitCost),
                                },
                              }))
                            }
                            className="w-full rounded border border-zinc-300 px-2 py-1 text-xs dark:border-[#292929] dark:bg-[#111111]"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-zinc-500">
                            Invoice Unit Cost (PO: {currencySymbol}
                            {item.unitCost.toFixed(2)})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={getLineCost(item)}
                            onChange={(e) =>
                              setLineEdits((prev) => ({
                                ...prev,
                                [item.id]: {
                                  qty: prev[item.id]?.qty ?? String(getLineQty(item)),
                                  unitCost: e.target.value,
                                },
                              }))
                            }
                            className="w-full rounded border border-zinc-300 px-2 py-1 text-xs dark:border-[#292929] dark:bg-[#111111]"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  previewSummary.willMatch
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                }`}
              >
                {previewSummary.willMatch
                  ? `3-Way Check Preview: MATCHED (${currencySymbol}${(previewSummary.subTotal + (Number(taxAmount) || 0)).toFixed(2)})`
                  : "3-Way Check Preview: VARIANCE_HOLD — Qty/cost variance or unreceived GRN detected. Admin verification required before payment."}
              </div>

              <div>
                <label className="block text-xs font-medium">Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional AP remarks"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <LoadingButton
                type="submit"
                loading={submitting}
                loadingText="Matching..."
                className="w-full rounded-md bg-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Record &amp; Run 3-Way Match</span>
              </LoadingButton>
            </>
          )}
        </form>
      )}

      <div
        className={`${
          canCreateInvoice ? "lg:col-span-7" : "lg:col-span-12"
        } rounded-lg border border-zinc-200 bg-white dark:border-[#292929] dark:bg-[#141414]`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-5 py-3 dark:border-[#292929]">
          <div>
            <h2 className="text-sm font-semibold">Accounts Payable &amp; 3-Way Match Ledger</h2>
            <p className="text-[11px] text-zinc-500">
              {filteredInvoices.length} of {invoices.length} invoices shown
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by 3-way match status"
              value={matchFilter}
              onChange={(e) => setMatchFilter(e.target.value)}
              className="rounded border border-zinc-300 px-2 py-1 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="ALL">All Match Statuses</option>
              <option value="MATCHED">MATCHED</option>
              <option value="VARIANCE_HOLD">VARIANCE_HOLD</option>
              <option value="APPROVED_WITH_VARIANCE">APPROVED_WITH_VARIANCE</option>
              <option value="REJECTED">REJECTED</option>
            </select>
            <select
              aria-label="Filter by AP payment status"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="rounded border border-zinc-300 px-2 py-1 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="ALL">All AP Statuses</option>
              <option value="UNPAID">UNPAID</option>
              <option value="PARTIALLY_PAID">PARTIALLY_PAID</option>
              <option value="PAID">PAID</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] text-zinc-500 dark:border-[#292929] dark:bg-[#111111]">
                <th className="px-3 py-2">Invoice / PO</th>
                <th className="px-3 py-2">3-Way Comparison</th>
                <th className="px-3 py-2 text-right">Total / Paid</th>
                <th className="px-3 py-2">Match &amp; AP Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-[#242424]">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-zinc-500">
                    No supplier invoices match the current filter.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const canResolveThis =
                    canApproveInvoice && inv.recordedBy.id !== currentUserId;
                  const canPay =
                    canApproveInvoice &&
                    (inv.matchStatus === "MATCHED" ||
                      inv.matchStatus === "APPROVED_WITH_VARIANCE") &&
                    inv.paymentStatus !== "PAID" &&
                    inv.paymentStatus !== "CANCELLED";

                  return (
                    <tr key={inv.id}>
                      <td className="px-3 py-2.5 align-top">
                        <p className="font-mono font-semibold">{inv.invoiceNumber}</p>
                        <p className="text-[11px] text-zinc-500">
                          Vendor: {inv.vendorInvoiceNumber}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {inv.po.poNumber} · {inv.supplier.name}
                        </p>
                        <p className="text-[10px] text-zinc-400">
                          Recorded by {inv.recordedBy.name} ·{" "}
                          <FormattedDateTime value={inv.createdAt} />
                        </p>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {inv.items.map((it) => (
                          <div key={it.id} className="text-[11px]">
                            <span className="font-medium">{it.product.sku}</span>: PO {it.poOrderedQty}{" "}
                            / GRN {it.grnAcceptedQty} / INV {it.invoicedQty} @ {currencySymbol}
                            {it.unitCost.toFixed(2)}
                            {it.lineMatchNote && (
                              <p className="text-[10px] text-zinc-500">{it.lineMatchNote}</p>
                            )}
                          </div>
                        ))}
                        {inv.varianceSummary && (
                          <p className="mt-1 text-[10px] text-zinc-500">{inv.varianceSummary}</p>
                        )}
                        {inv.rejectionReason && (
                          <p className="mt-1 text-[10px] text-rose-600">
                            Rejected: {inv.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right align-top tabular-nums">
                        <p className="font-semibold">
                          {currencySymbol}
                          {inv.totalAmount.toFixed(2)}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Paid: {currencySymbol}
                          {inv.paidAmount.toFixed(2)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 align-top space-y-1">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            inv.matchStatus === "MATCHED"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : inv.matchStatus === "APPROVED_WITH_VARIANCE"
                                ? "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                                : inv.matchStatus === "VARIANCE_HOLD"
                                  ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                          }`}
                        >
                          {inv.matchStatus}
                        </span>
                        <div>
                          <span className="inline-block rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-[#242424] dark:text-zinc-300">
                            AP: {inv.paymentStatus}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top">
                        <div className="flex flex-col items-end gap-1.5">
                          {inv.matchStatus === "VARIANCE_HOLD" &&
                            (canResolveThis ? (
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  disabled={busyId === inv.id}
                                  onClick={() =>
                                    setResolveTarget({
                                      id: inv.id,
                                      invoiceNumber: inv.invoiceNumber,
                                      decision: "APPROVE",
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                >
                                  <Check className="h-3 w-3" />
                                  Approve Variance
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === inv.id}
                                  onClick={() =>
                                    setResolveTarget({
                                      id: inv.id,
                                      invoiceNumber: inv.invoiceNumber,
                                      decision: "REJECT",
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                >
                                  <X className="h-3 w-3" />
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-zinc-400">
                                {inv.recordedBy.id === currentUserId
                                  ? "Self-approval blocked"
                                  : "Admin verification required"}
                              </span>
                            ))}

                          {canPay && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayTarget(inv);
                                setPayAmount(
                                  Math.max(0.01, inv.totalAmount - inv.paidAmount).toFixed(2),
                                );
                                setPayRef(`UTR-${Date.now().toString().slice(-6)}`);
                              }}
                              className="inline-flex items-center gap-1 rounded bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-[#F5F5F5] dark:text-[#090909]"
                            >
                              <CreditCard className="h-3 w-3" />
                              Record Payment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RejectReasonDialog
        open={resolveTarget !== null}
        title={
          resolveTarget?.decision === "APPROVE"
            ? `Approve 3-Way Variance for ${resolveTarget.invoiceNumber}`
            : `Reject Supplier Invoice ${resolveTarget?.invoiceNumber ?? ""}`
        }
        subtitle={
          resolveTarget?.decision === "APPROVE"
            ? "Document why this PO/GRN vs invoice discrepancy is authorized for AP payment."
            : "Provide a rejection reason to notify the Purchase Manager and log to AuditLog."
        }
        confirmLabel={
          resolveTarget?.decision === "APPROVE" ? "Confirm Variance Approval" : "Confirm Rejection"
        }
        loading={resolveTarget !== null && busyId === resolveTarget.id}
        onClose={() => setResolveTarget(null)}
        onConfirm={async (reason) => {
          if (!resolveTarget) return null;
          const err = await handleResolveInvoice(
            resolveTarget.id,
            resolveTarget.decision,
            reason,
          );
          if (!err) setResolveTarget(null);
          return err;
        }}
      />

      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md space-y-3 rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <h3 className="text-sm font-semibold">
              Record AP Payment — {payTarget.invoiceNumber}
            </h3>
            <p className="text-xs text-zinc-500">
              Remaining balance: {currencySymbol}
              {Math.max(0, payTarget.totalAmount - payTarget.paidAmount).toFixed(2)}
            </p>
            <div>
              <label className="block text-xs font-medium">
                Payment Amount ({currencySymbol}) *
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Payment Reference (UTR / Ref) *</label>
              <input
                required
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded border border-zinc-300 px-3 py-1.5 text-xs dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={busyId === payTarget.id}
                loadingText="Posting..."
                className="rounded bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary-foreground)]"
              >
                Confirm Payment
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
