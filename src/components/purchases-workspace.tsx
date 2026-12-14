"use client";

import type { Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { ArrowRightCircle, Check, FileText, Plus, Receipt, ShoppingCart, X } from "lucide-react";
import { useCallback, useState } from "react";
import {
  InvoicesApPanel,
  type SupplierInvoiceRow,
} from "@/components/invoices-ap-panel";
import { useAppUi } from "@/components/providers";
import { RejectReasonDialog } from "@/components/reject-reason-dialog";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";

interface OptionRef {
  id: string;
  code: string;
  name: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  unit: string;
  costPrice: number;
  weightedAvgCost: number;
}

export interface PrRow {
  id: string;
  prNumber: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "CONVERTED";
  notes: string | null;
  createdAt: string;
  warehouse: OptionRef;
  requestedBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
  purchaseOrder: { id: string; poNumber: string } | null;
  items: Array<{
    id: string;
    productId: string;
    requestedQty: number;
    estimatedUnitCost: number;
    product: { id: string; sku: string; name: string; unit: string };
  }>;
}

export interface PoRow {
  id: string;
  poNumber: string;
  status:
    | "DRAFT"
    | "PENDING_APPROVAL"
    | "APPROVED"
    | "PARTIALLY_RECEIVED"
    | "RECEIVED"
    | "CANCELLED";
  totalAmount: number;
  expectedDeliveryDate: string | null;
  createdAt: string;
  supplier: OptionRef & { status: string };
  warehouse: OptionRef;
  pr: { id: string; prNumber: string } | null;
  createdBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
  items: Array<{
    id: string;
    productId: string;
    orderedQty: number;
    receivedAcceptedQty: number;
    unitCost: number;
    product: { id: string; sku: string; name: string; unit: string };
  }>;
}

function makeKey(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function PurchasesWorkspace({
  currentUserId,
  userRole,
  permissions,
  currencySymbol,
  warehouses,
  activeSuppliers,
  activeProducts,
  initialPrs,
  initialPos,
  initialInvoices,
}: {
  currentUserId: string;
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  warehouses: OptionRef[];
  activeSuppliers: OptionRef[];
  activeProducts: ProductOption[];
  initialPrs: PrRow[];
  initialPos: PoRow[];
  initialInvoices: SupplierInvoiceRow[];
}) {
  const { pushToast } = useAppUi();
  const [tab, setTab] = useState<"prs" | "pos" | "invoices">("prs");

  const canCreatePr = hasPermission(userRole, PERMISSIONS.PR_CREATE, permissions);
  const canApprovePr = hasPermission(userRole, PERMISSIONS.PR_APPROVE, permissions);
  const canCreatePo = hasPermission(userRole, PERMISSIONS.PO_CREATE, permissions);
  const canApprovePo = hasPermission(userRole, PERMISSIONS.PO_APPROVE, permissions);

  const [prs, setPrs] = useState<PrRow[]>(initialPrs);
  const [pos, setPos] = useState<PoRow[]>(initialPos);
  const [invoices, setInvoices] = useState<SupplierInvoiceRow[]>(initialInvoices);

  // Create PR state
  const [prWhId, setPrWhId] = useState(warehouses[0]?.id ?? "");
  const [prProdId, setPrProdId] = useState(activeProducts[0]?.id ?? "");
  const [prQty, setPrQty] = useState("20");
  const [prNotes, setPrNotes] = useState("");
  const [prKey, setPrKey] = useState(() => makeKey("pr"));
  const [creatingPr, setCreatingPr] = useState(false);

  // Create PO state
  const [poPrId, setPoPrId] = useState("");
  const [poSupplierId, setPoSupplierId] = useState(activeSuppliers[0]?.id ?? "");
  const [poWhId, setPoWhId] = useState(warehouses[0]?.id ?? "");
  const [poProdId, setPoProdId] = useState(activeProducts[0]?.id ?? "");
  const [poQty, setPoQty] = useState("20");
  const [poUnitCost, setPoUnitCost] = useState(String(activeProducts[0]?.costPrice ?? 100));
  const [poExpectedDate, setPoExpectedDate] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [poKey, setPoKey] = useState(() => makeKey("po"));
  const [creatingPo, setCreatingPo] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{
    kind: "PR" | "PO";
    id: string;
    label: string;
  } | null>(null);

  const reloadAll = useCallback(async () => {
    const [prRes, poRes, invRes] = await Promise.all([
      fetch("/api/purchases/requests"),
      fetch("/api/purchases/orders"),
      fetch("/api/purchases/invoices"),
    ]);
    if (prRes.ok) setPrs((await prRes.json()).purchaseRequests);
    if (poRes.ok) setPos((await poRes.json()).purchaseOrders);
    if (invRes.ok) setInvoices((await invRes.json()).invoices ?? []);
  }, []);

  async function handleCreatePr(e: React.FormEvent) {
    e.preventDefault();
    setCreatingPr(true);
    try {
      const res = await fetch("/api/purchases/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: prWhId,
          idempotencyKey: prKey,
          notes: prNotes,
          items: [{ productId: prProdId, requestedQty: Number(prQty) }],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "PR failed", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Purchase Request created",
        message: data.purchaseRequest.prNumber,
      });
      setPrNotes("");
      setPrKey(makeKey("pr"));
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create PR." });
    } finally {
      setCreatingPr(false);
    }
  }

  async function handleResolvePr(
    id: string,
    decision: "APPROVE" | "REJECT",
    rejectionReason?: string,
  ): Promise<string | null> {
    setBusyDocId(id);
    try {
      const res = await fetch(`/api/purchases/requests/${id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update PR.";
        pushToast({ type: "error", title: "PR action rejected", message: msg });
        return msg;
      }
      pushToast({
        type: "success",
        title: `PR ${decision === "APPROVE" ? "approved" : "rejected"}`,
        message: data.purchaseRequest.prNumber,
      });
      await reloadAll();
      return null;
    } finally {
      setBusyDocId(null);
    }
  }

  function prefillPoFromPr(pr: PrRow) {
    setPoPrId(pr.id);
    setPoWhId(pr.warehouse.id);
    const firstItem = pr.items[0];
    if (firstItem) {
      setPoProdId(firstItem.productId);
      setPoQty(String(firstItem.requestedQty));
      setPoUnitCost(String(firstItem.estimatedUnitCost));
    }
    setTab("pos");
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    setCreatingPo(true);
    try {
      const linkedPr = prs.find((p) => p.id === poPrId);
      const items =
        linkedPr && linkedPr.items.length > 1
          ? linkedPr.items.map((it) => ({
              productId: it.productId,
              orderedQty: it.requestedQty,
              unitCost: it.estimatedUnitCost,
            }))
          : [
              {
                productId: poProdId,
                orderedQty: Number(poQty),
                unitCost: Number(poUnitCost),
              },
            ];

      const res = await fetch("/api/purchases/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prId: poPrId || undefined,
          supplierId: poSupplierId,
          warehouseId: poWhId,
          idempotencyKey: poKey,
          expectedDeliveryDate: poExpectedDate || undefined,
          notes: poNotes,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "PO failed", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Purchase Order prepared",
        message: `${data.purchaseOrder.poNumber} awaiting Admin approval`,
      });
      setPoPrId("");
      setPoNotes("");
      setPoKey(makeKey("po"));
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create PO." });
    } finally {
      setCreatingPo(false);
    }
  }

  async function handleResolvePo(
    id: string,
    decision: "APPROVE" | "REJECT",
    rejectionReason?: string,
  ): Promise<string | null> {
    setBusyDocId(id);
    try {
      const res = await fetch(`/api/purchases/orders/${id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update PO.";
        pushToast({ type: "error", title: "PO action rejected", message: msg });
        return msg;
      }
      pushToast({
        type: "success",
        title: decision === "APPROVE" ? "PO Approved for Receiving" : "PO Cancelled",
        message: data.purchaseOrder.poNumber,
      });
      await reloadAll();
      return null;
    } finally {
      setBusyDocId(null);
    }
  }

  const approvedPrs = prs.filter((p) => p.status === "APPROVED");

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
          Procurement: Purchase Requests &amp; Purchase Orders
        </h1>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
          Universal no-self-approval enforced across PR approvals (Purchase Manager / Admin) and PO
          approvals (Admin only). Inactive suppliers and products are blocked.
        </p>

        <div className="mt-4 flex gap-2 border-t border-zinc-100 pt-3 dark:border-[#292929]">
          <button
            type="button"
            onClick={() => setTab("prs")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "prs"
                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#111111] dark:text-[#A3A3A3]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Purchase Requests ({prs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("pos")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "pos"
                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#111111] dark:text-[#A3A3A3]"
            }`}
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            <span>Purchase Orders ({pos.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("invoices")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "invoices"
                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#111111] dark:text-[#A3A3A3]"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>3-Way Invoices &amp; AP ({invoices.length})</span>
          </button>
        </div>
      </div>

      {tab === "prs" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {canCreatePr && (
            <form
              onSubmit={handleCreatePr}
              className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4 dark:border-[#292929] dark:bg-[#141414]"
            >
              <div className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-[var(--foreground)]" />
                <h2 className="text-sm font-semibold">Raise Purchase Request</h2>
              </div>
              <div>
                <label className="block text-xs font-medium">Target Warehouse *</label>
                <select
                  value={prWhId}
                  onChange={(e) => setPrWhId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Active Product *</label>
                <select
                  value={prProdId}
                  onChange={(e) => setPrProdId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Requested Qty *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={prQty}
                  onChange={(e) => setPrQty(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Notes</label>
                <input
                  type="text"
                  value={prNotes}
                  onChange={(e) => setPrNotes(e.target.value)}
                  placeholder="Reorder replenishment"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <LoadingButton
                type="submit"
                loading={creatingPr}
                loadingText="Submitting..."
                className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Submit Purchase Request
              </LoadingButton>
            </form>
          )}

          <div className="rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-8 dark:border-[#292929] dark:bg-[#141414]">
            <h2 className="text-sm font-semibold">Purchase Request Queue</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2">PR #</th>
                    <th className="px-3 py-2">Warehouse &amp; Items</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {prs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                        No purchase requests yet.
                      </td>
                    </tr>
                  ) : (
                    prs.map((pr) => {
                      const canResolveThis =
                        canApprovePr &&
                        pr.status === "PENDING_APPROVAL" &&
                        pr.requestedBy.id !== currentUserId;
                      return (
                        <tr key={pr.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{pr.prNumber}</div>
                            <div className="text-[11px] text-zinc-500">
                              By {pr.requestedBy.name}
                            </div>
                            <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                              <FormattedDateTime value={pr.createdAt} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono">{pr.warehouse.code}</div>
                            {pr.items.map((it) => (
                              <div key={it.id} className="font-mono text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
                                {it.product.sku}: {it.requestedQty} {it.product.unit}
                              </div>
                            ))}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                pr.status === "APPROVED" || pr.status === "CONVERTED"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : pr.status === "PENDING_APPROVAL"
                                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              }`}
                            >
                              {pr.status}
                            </span>
                            {pr.purchaseOrder && (
                              <div className="mt-1 font-mono text-[11px] text-[var(--foreground)]">
                                → {pr.purchaseOrder.poNumber}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            {pr.status === "PENDING_APPROVAL" && canResolveThis && (
                              <div className="inline-flex gap-1.5">
                                <LoadingButton
                                  type="button"
                                  loading={busyDocId === pr.id}
                                  loadingText="..."
                                  onClick={() => void handleResolvePr(pr.id, "APPROVE")}
                                  className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                >
                                  <Check className="h-3 w-3" /> Approve
                                </LoadingButton>
                                <LoadingButton
                                  type="button"
                                  loading={busyDocId === pr.id}
                                  loadingText="..."
                                  onClick={() =>
                                    setRejectTarget({ kind: "PR", id: pr.id, label: pr.prNumber })
                                  }
                                  className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                >
                                  <X className="h-3 w-3" /> Reject
                                </LoadingButton>
                              </div>
                            )}
                            {pr.status === "PENDING_APPROVAL" &&
                              pr.requestedBy.id === currentUserId && (
                                <span className="text-[11px] text-zinc-400">
                                  Self-approval blocked
                                </span>
                              )}
                            {pr.status === "APPROVED" && canCreatePo && (
                              <button
                                type="button"
                                onClick={() => prefillPoFromPr(pr)}
                                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--secondary)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
                              >
                                <ArrowRightCircle className="h-3 w-3" /> Convert to PO
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "pos" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {canCreatePo && (
            <form
              onSubmit={handleCreatePo}
              className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4 dark:border-[#292929] dark:bg-[#141414]"
            >
              <h2 className="text-sm font-semibold">Prepare Purchase Order</h2>
              <div>
                <label className="block text-xs font-medium">
                  Link Approved PR (Optional)
                </label>
                <select
                  value={poPrId}
                  onChange={(e) => setPoPrId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  <option value="">Standalone PO</option>
                  {approvedPrs.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.prNumber} ({pr.warehouse.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Active Supplier *</label>
                <select
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {activeSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Destination Warehouse *</label>
                <select
                  value={poWhId}
                  onChange={(e) => setPoWhId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Active Product *</label>
                <select
                  value={poProdId}
                  onChange={(e) => {
                    const p = activeProducts.find((x) => x.id === e.target.value);
                    setPoProdId(e.target.value);
                    if (p) setPoUnitCost(String(p.costPrice));
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium">Ordered Qty *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={poQty}
                    onChange={(e) => setPoQty(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">
                    Unit Cost ({currencySymbol}) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={poUnitCost}
                    onChange={(e) => setPoUnitCost(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Expected Delivery</label>
                <input
                  type="date"
                  value={poExpectedDate}
                  onChange={(e) => setPoExpectedDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <LoadingButton
                type="submit"
                loading={creatingPo}
                loadingText="Creating PO..."
                className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Create Purchase Order
              </LoadingButton>
            </form>
          )}

          <div
            className={`rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414] ${
              canCreatePo ? "lg:col-span-8" : "lg:col-span-12"
            }`}
          >
            <h2 className="text-sm font-semibold">Purchase Orders</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2">PO #</th>
                    <th className="px-3 py-2">Supplier &amp; WH</th>
                    <th className="px-3 py-2">Items (Accepted/Ordered)</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Admin Approval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {pos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                        No purchase orders created yet.
                      </td>
                    </tr>
                  ) : (
                    pos.map((po) => {
                      const canApproveThis =
                        canApprovePo &&
                        po.status === "PENDING_APPROVAL" &&
                        po.createdBy.id !== currentUserId;
                      return (
                        <tr key={po.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{po.poNumber}</div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              {currencySymbol}
                              {po.totalAmount.toLocaleString("en-IN")}
                            </div>
                            <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                              <FormattedDateTime value={po.createdAt} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div>{po.supplier.name}</div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              → {po.warehouse.code}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono text-[11px]">
                            {po.items.map((it) => (
                              <div key={it.id}>
                                {it.product.sku}: {it.receivedAcceptedQty}/{it.orderedQty} @{" "}
                                {currencySymbol}
                                {it.unitCost}
                              </div>
                            ))}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                po.status === "APPROVED" || po.status === "RECEIVED"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : po.status === "PARTIALLY_RECEIVED"
                                    ? "border border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300"
                                    : po.status === "PENDING_APPROVAL"
                                      ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                      : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              }`}
                            >
                              {po.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            {po.status === "PENDING_APPROVAL" ? (
                              canApproveThis ? (
                                <div className="inline-flex gap-1.5">
                                  <LoadingButton
                                    type="button"
                                    loading={busyDocId === po.id}
                                    loadingText="..."
                                    onClick={() => void handleResolvePo(po.id, "APPROVE")}
                                    className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                  >
                                    Approve PO
                                  </LoadingButton>
                                  <LoadingButton
                                    type="button"
                                    loading={busyDocId === po.id}
                                    loadingText="..."
                                    onClick={() =>
                                      setRejectTarget({ kind: "PO", id: po.id, label: po.poNumber })
                                    }
                                    className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                  >
                                    Cancel
                                  </LoadingButton>
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400">
                                  {po.createdBy.id === currentUserId
                                    ? "Self-approval blocked"
                                    : "Admin approval required"}
                                </span>
                              )
                            ) : (
                              <span className="text-[11px] text-zinc-500">
                                {po.approvedBy ? `By ${po.approvedBy.name}` : "—"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "invoices" && (
        <InvoicesApPanel
          currentUserId={currentUserId}
          userRole={userRole}
          permissions={permissions}
          currencySymbol={currencySymbol}
          pos={pos}
          invoices={invoices}
          onReload={reloadAll}
        />
      )}

      <RejectReasonDialog
        open={rejectTarget !== null}
        title={
          rejectTarget?.kind === "PO"
            ? `Cancel Purchase Order ${rejectTarget.label}`
            : `Reject Purchase Request ${rejectTarget?.label ?? ""}`
        }
        subtitle="Provide a clear rejection reason for the procurement audit trail."
        confirmLabel={rejectTarget?.kind === "PO" ? "Confirm PO Cancellation" : "Confirm PR Rejection"}
        loading={rejectTarget !== null && busyDocId === rejectTarget.id}
        onClose={() => setRejectTarget(null)}
        onConfirm={async (reason) => {
          if (!rejectTarget) return null;
          const err =
            rejectTarget.kind === "PR"
              ? await handleResolvePr(rejectTarget.id, "REJECT", reason)
              : await handleResolvePo(rejectTarget.id, "REJECT", reason);
          if (!err) setRejectTarget(null);
          return err;
        }}
      />
    </div>
  );
}
