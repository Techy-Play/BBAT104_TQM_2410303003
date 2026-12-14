"use client";

import type { CustomerOrderStatus, CustomerPaymentStatus } from "@prisma/client";
import { CheckCircle2, CreditCard, Download, FileText, Plus, ShoppingCart, Trash2, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { RejectReasonDialog } from "@/components/reject-reason-dialog";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { formatUtcDateTime } from "@/lib/format";
import { downloadDocumentPdf } from "@/lib/invoice-pdf";

export interface CustomerCatalogItem {
  id: string;
  storeId?: string | null;
  sku: string;
  name: string;
  unit: string;
  sellingPrice: number;
  stockByWarehouse: Record<string, number>;
}

export interface CustomerOrderRow {
  id: string;
  orderNumber: string;
  invoiceNumber: string;
  status: CustomerOrderStatus;
  paymentStatus: CustomerPaymentStatus;
  totalAmount: number;
  notes: string | null;
  rejectionReason: string | null;
  createdAt: string;
  customer: { id: string; name: string; email: string; username: string | null };
  warehouse: { code: string; name: string };
  items: Array<{
    id: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    product: { sku: string; name: string; unit: string };
  }>;
}

interface CustomerPortalProps {
  currentUserId: string;
  currencySymbol: string;
  warehouses: Array<{
    id: string;
    code: string;
    name: string;
    storeId?: string | null;
    store?: { id: string; code: string; name: string } | null;
  }>;
  catalog: CustomerCatalogItem[];
  initialOrders: CustomerOrderRow[];
  canCreateOrder: boolean;
  canManageOrders: boolean;
}

export function CustomerPortal({
  currentUserId,
  currencySymbol,
  warehouses,
  catalog,
  initialOrders,
  canCreateOrder,
  canManageOrders,
}: CustomerPortalProps) {
  const { pushToast } = useAppUi();

  const [orders, setOrders] = useState<CustomerOrderRow[]>(initialOrders);
  const stores = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const w of warehouses) {
      if (w.store) {
        map.set(w.store.id, w.store);
      }
    }
    return Array.from(map.values());
  }, [warehouses]);
  const [selectedStoreId, setSelectedStoreId] = useState(
    stores[0]?.id ?? warehouses[0]?.storeId ?? "",
  );
  const storeWarehouses = useMemo(
    () =>
      selectedStoreId
        ? warehouses.filter((w) => w.storeId === selectedStoreId)
        : warehouses,
    [warehouses, selectedStoreId],
  );
  const storeCatalog = useMemo(
    () =>
      selectedStoreId
        ? catalog.filter((c) => !c.storeId || c.storeId === selectedStoreId)
        : catalog,
    [catalog, selectedStoreId],
  );
  const [warehouseId, setWarehouseId] = useState(
    storeWarehouses[0]?.id ?? warehouses[0]?.id ?? "",
  );
  const [selectedProductId, setSelectedProductId] = useState(catalog[0]?.id ?? "");
  const [qty, setQty] = useState(1);
  const [draftLines, setDraftLines] = useState<Array<{ productId: string; qty: number }>>([]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [rejectTargetOrder, setRejectTargetOrder] = useState<CustomerOrderRow | null>(null);

  const productMap = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);

  function addLine() {
    if (!selectedProductId || qty < 1) return;
    const prod = productMap.get(selectedProductId);
    const avail = prod?.stockByWarehouse[warehouseId] ?? 0;
    if (qty > avail) {
      pushToast({
        type: "error",
        title: "Exceeds available stock",
        message: `Only ${avail} unit(s) available in selected warehouse.`,
      });
      return;
    }
    setDraftLines((prev) => {
      const existing = prev.find((l) => l.productId === selectedProductId);
      if (existing) {
        return prev.map((l) =>
          l.productId === selectedProductId ? { ...l, qty: l.qty + qty } : l,
        );
      }
      return [...prev, { productId: selectedProductId, qty }];
    });
  }

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreateOrder || draftLines.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/customer/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId,
          notes,
          items: draftLines,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Order rejected", message: data.error });
        return;
      }
      const created: CustomerOrderRow = {
        ...data.order,
        paymentStatus: data.order.paymentStatus ?? "UNPAID",
        totalAmount: Number(data.order.totalAmount),
        items: data.order.items.map((it: { id: string; qty: number; unitPrice: number; lineTotal: number; product: { sku: string; name: string; unit: string } }) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          lineTotal: Number(it.lineTotal),
        })),
      };
      setOrders((prev) => [created, ...prev]);
      setDraftLines([]);
      setNotes("");
      pushToast({
        type: "success",
        title: `Order ${created.orderNumber} submitted`,
        message: "Queued for internal verification & dispatch.",
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not submit order." });
    } finally {
      setSubmitting(false);
    }
  }

  async function resolveOrder(
    id: string,
    decision: "APPROVE_FULFILL" | "REJECT" | "MARK_PAID" | "WAIVE_PAYMENT",
    rejectionReason?: string,
  ): Promise<string | null> {
    setBusyOrderId(id);
    try {
      const res = await fetch(`/api/customer/orders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update order.";
        pushToast({ type: "error", title: "Action rejected", message: msg });
        return msg;
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === id
            ? {
                ...o,
                status: data.order.status,
                paymentStatus: data.order.paymentStatus ?? o.paymentStatus,
                rejectionReason: data.order.rejectionReason ?? null,
              }
            : o,
        ),
      );
      pushToast({
        type: "success",
        title:
          decision === "APPROVE_FULFILL"
            ? "Order approved & fulfilled"
            : decision === "REJECT"
              ? "Order rejected"
              : "Payment status updated",
      });
      return null;
    } catch {
      const msg = "Failed to resolve order.";
      pushToast({ type: "error", title: "Network error", message: msg });
      return msg;
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCancelOwnOrder(id: string) {
    setBusyOrderId(id);
    try {
      const res = await fetch(`/api/customer/orders/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Cancel failed", message: data.error });
        return;
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === id ? { ...o, status: data.order.status } : o)),
      );
      pushToast({ type: "success", title: "Order cancelled", message: data.order.orderNumber });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not cancel order." });
    } finally {
      setBusyOrderId(null);
    }
  }

  async function downloadInvoicePdf(order: CustomerOrderRow) {
    await downloadDocumentPdf({
      documentLabel: "B2B Commercial Order Invoice",
      invoiceNumber: order.invoiceNumber,
      referenceNumber: order.orderNumber,
      issuedAt: formatUtcDateTime(order.createdAt),
      partyTitle: "B2B Client",
      partyName: order.customer.name,
      partyDetail: order.customer.email,
      warehouseLabel: `${order.warehouse.code} (${order.warehouse.name})`,
      paymentLabel: `B2B Account (${order.paymentStatus})`,
      statusLabel: order.status,
      currencySymbol,
      totalAmount: order.totalAmount,
      items: order.items.map((it) => ({
        sku: it.product.sku,
        name: it.product.name,
        unit: it.product.unit,
        qty: it.qty,
        unitPrice: it.unitPrice,
        lineTotal: it.lineTotal,
      })),
      footerNote: "StockFlow B2B Portal | Inventory deducted only upon internal approval & fulfillment",
    });
  }

  function downloadInvoiceCsv(order: CustomerOrderRow) {
    const safeCell = (v: unknown) => {
      const s = String(v ?? "");
      return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    };
    const lines = [
      ["Invoice", order.invoiceNumber, "Order", order.orderNumber, "Status", order.status].join(","),
      ["SKU", "Product", "Qty", "Unit Price", "Line Total"].join(","),
      ...order.items.map((it) =>
        [
          safeCell(it.product.sku),
          `"${safeCell(it.product.name).replace(/"/g, '""')}"`,
          it.qty,
          it.unitPrice.toFixed(2),
          it.lineTotal.toFixed(2),
        ].join(","),
      ),
      ["TOTAL", "", "", "", order.totalAmount.toFixed(2)].join(","),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${order.invoiceNumber}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
          B2B Customer Portal
        </h1>
        <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
          Check permitted catalog stock availability, submit B2B replenishment orders, and track or
          download only your own organization&apos;s orders and invoices.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {canCreateOrder && (
          <form
            onSubmit={submitOrder}
            className="space-y-4 rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Place B2B Order</h2>
            </div>

            <div className="space-y-3">
              {stores.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Seller Store
                  </label>
                  <select
                    value={selectedStoreId}
                    onChange={(e) => {
                      const nextStoreId = e.target.value;
                      setSelectedStoreId(nextStoreId);
                      const firstWh = warehouses.find((w) => w.storeId === nextStoreId);
                      setWarehouseId(firstWh?.id ?? "");
                      const firstProd = catalog.find((c) => !c.storeId || c.storeId === nextStoreId);
                      setSelectedProductId(firstProd?.id ?? "");
                      setDraftLines([]);
                    }}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                  Dispatch Warehouse
                </label>
                <select
                  value={warehouseId}
                  onChange={(e) => {
                    setWarehouseId(e.target.value);
                    setDraftLines([]);
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {storeWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Product
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  >
                    {storeCatalog.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} ({p.stockByWarehouse[warehouseId] ?? 0} avail)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Qty
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#1E1E1E]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Product Line
              </button>

              {draftLines.length > 0 && (
                <div className="space-y-1.5 rounded border border-zinc-200 p-2.5 text-xs dark:border-[#292929]">
                  {draftLines.map((line) => {
                    const p = productMap.get(line.productId);
                    return (
                      <div key={line.productId} className="flex items-center justify-between">
                        <span>
                          {p?.sku} — {p?.name} × <strong>{line.qty}</strong>
                        </span>
                        <span className="font-mono">
                          {currencySymbol}
                          {((p?.sellingPrice ?? 0) * line.qty).toLocaleString("en-IN")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                  Delivery Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reference..."
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
            </div>

            <LoadingButton
              type="submit"
              disabled={draftLines.length === 0}
              loading={submitting}
              loadingText="Submitting Order..."
              className="w-full justify-center rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50"
            >
              Submit B2B Order
            </LoadingButton>
          </form>
        )}

        <div
          className={`rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414] ${
            canCreateOrder ? "lg:col-span-7" : "lg:col-span-12"
          }`}
        >
          <h2 className="text-sm font-semibold">Permitted Catalog Availability</h2>
          <div className="mt-3 max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2 font-semibold">SKU</th>
                  <th className="px-3 py-2 font-semibold">Product</th>
                  <th className="px-3 py-2 font-semibold text-right">Price</th>
                  <th className="px-3 py-2 font-semibold text-right">Available Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {storeCatalog.map((p) => {
                  const totalAvail = Object.values(p.stockByWarehouse).reduce((a, b) => a + b, 0);
                  return (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-mono">{p.sku}</td>
                      <td className="px-3 py-2">{p.name}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {currencySymbol}
                        {p.sellingPrice.toLocaleString("en-IN")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {totalAvail > 0 ? `${totalAvail} ${p.unit}` : "Out of Stock"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Orders & Invoices */}
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <h2 className="text-sm font-semibold">
          {canManageOrders ? "Customer Orders (Internal Fulfillment Queue)" : "My Orders & Invoices"}
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2 font-semibold">Order / Invoice</th>
                {canManageOrders && <th className="px-3 py-2 font-semibold">Customer</th>}
                <th className="px-3 py-2 font-semibold">Items</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold text-right">Total</th>
                <th className="px-3 py-2 font-semibold">Placed</th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="px-3 py-2.5 font-mono">
                    <div className="font-medium">{o.orderNumber}</div>
                    <div className="text-[10px] text-zinc-500">{o.invoiceNumber}</div>
                  </td>
                  {canManageOrders && (
                    <td className="px-3 py-2.5">
                      {o.customer.name}
                      <div className="font-mono text-[10px] text-zinc-500">{o.customer.email}</div>
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    {o.items.map((it) => `${it.product.sku}×${it.qty}`).join(", ")}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium dark:bg-[#242424]">
                        {o.status}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          o.paymentStatus === "PAID"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : o.paymentStatus === "WAIVED"
                              ? "bg-zinc-100 text-zinc-600 dark:bg-[#242424] dark:text-[#A3A3A3]"
                              : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        {o.paymentStatus}
                      </span>
                    </div>
                    {o.rejectionReason && (
                      <div className="mt-0.5 text-[10px] text-rose-600">{o.rejectionReason}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {currencySymbol}
                    {o.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    <FormattedDateTime value={o.createdAt} />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => void downloadInvoicePdf(o)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#242424]"
                      >
                        <FileText className="h-3 w-3" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadInvoiceCsv(o)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#242424]"
                      >
                        <Download className="h-3 w-3" />
                        CSV
                      </button>
                      {o.status === "PENDING_APPROVAL" && o.customer.id === currentUserId && (
                        <button
                          type="button"
                          disabled={busyOrderId === o.id}
                          onClick={() => void handleCancelOwnOrder(o.id)}
                          className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                          Cancel
                        </button>
                      )}
                      {canManageOrders && o.status === "FULFILLED" && o.paymentStatus === "UNPAID" && (
                        <button
                          type="button"
                          disabled={busyOrderId === o.id}
                          onClick={() => void resolveOrder(o.id, "MARK_PAID")}
                          className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                        >
                          <CreditCard className="h-3 w-3" />
                          Mark Paid
                        </button>
                      )}
                      {canManageOrders && o.status === "PENDING_APPROVAL" && o.customer.id !== currentUserId && (
                        <>
                          <button
                            type="button"
                            disabled={busyOrderId === o.id}
                            onClick={() => void resolveOrder(o.id, "APPROVE_FULFILL")}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Fulfill
                          </button>
                          <button
                            type="button"
                            disabled={busyOrderId === o.id}
                            onClick={() => setRejectTargetOrder(o)}
                            className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                          >
                            <XCircle className="h-3 w-3" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={canManageOrders ? 7 : 6} className="px-3 py-6 text-center text-zinc-500">
                    No customer orders placed yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RejectReasonDialog
        open={rejectTargetOrder !== null}
        title={`Reject Customer Order ${rejectTargetOrder?.orderNumber ?? ""}`}
        subtitle={`Client: ${rejectTargetOrder?.customer.name ?? ""}`}
        confirmLabel="Confirm Rejection"
        loading={rejectTargetOrder !== null && busyOrderId === rejectTargetOrder.id}
        onClose={() => setRejectTargetOrder(null)}
        onConfirm={async (reason) => {
          if (!rejectTargetOrder) return null;
          const err = await resolveOrder(rejectTargetOrder.id, "REJECT", reason);
          if (!err) setRejectTargetOrder(null);
          return err;
        }}
      />
    </div>
  );
}
