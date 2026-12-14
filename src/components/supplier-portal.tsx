"use client";

import type { DispatchStatus, PurchaseOrderStatus } from "@prisma/client";
import { AlertTriangle, Send, Truck } from "lucide-react";
import { useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";

export interface SupplierPoRow {
  id: string;
  poNumber: string;
  status: PurchaseOrderStatus;
  totalAmount: number;
  createdAt: string;
  warehouse: { code: string; name: string };
  items: Array<{
    id: string;
    orderedQty: number;
    receivedAcceptedQty: number;
    unitCost: number;
    product: { sku: string; name: string; unit: string };
  }>;
}

export interface SupplierDispatchRow {
  id: string;
  dispatchNumber: string;
  carrier: string;
  trackingRef: string;
  dispatchQtyInfo: string;
  notes: string | null;
  status: DispatchStatus;
  createdAt: string;
  po: { poNumber: string; status: PurchaseOrderStatus };
  supplier?: { code: string; name: string };
}

interface SupplierPortalProps {
  currencySymbol: string;
  supplier: { id: string; code: string; name: string; email: string; leadTimeDays: number } | null;
  purchaseOrders: SupplierPoRow[];
  initialDispatches: SupplierDispatchRow[];
  canSubmitDispatch: boolean;
  isInternalView: boolean;
}

export function SupplierPortal({
  currencySymbol,
  supplier,
  purchaseOrders,
  initialDispatches,
  canSubmitDispatch,
  isInternalView,
}: SupplierPortalProps) {
  const { pushToast } = useAppUi();
  const [dispatches, setDispatches] = useState<SupplierDispatchRow[]>(initialDispatches);

  const eligiblePOs = purchaseOrders.filter(
    (po) => po.status === "APPROVED" || po.status === "PARTIALLY_RECEIVED",
  );
  const [poId, setPoId] = useState(eligiblePOs[0]?.id ?? "");
  const [carrier, setCarrier] = useState("");
  const [trackingRef, setTrackingRef] = useState("");
  const [dispatchQtyInfo, setDispatchQtyInfo] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleDispatchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSubmitDispatch || !poId) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/supplier/dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poId,
          carrier,
          trackingRef,
          dispatchQtyInfo,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Dispatch rejected", message: data.error });
        return;
      }
      setDispatches((prev) => [data.dispatch, ...prev]);
      setCarrier("");
      setTrackingRef("");
      setDispatchQtyInfo("");
      setNotes("");
      pushToast({
        type: "success",
        title: `Dispatch ${data.dispatch.dispatchNumber} logged`,
        message: "Internal warehouse staff must still inspect & record GRN before stock increases.",
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not log dispatch." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
              Supplier Portal {supplier ? `— ${supplier.name} (${supplier.code})` : ""}
            </h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
              Isolated vendor workspace. Dispatch notices notify receiving teams only — stock
              balances update strictly after internal GRN inspection and verification.
            </p>
          </div>
          {supplier && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
              Lead Time: {supplier.leadTimeDays} days
            </span>
          )}
        </div>
      </div>

      {!isInternalView && !supplier && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This user account is not yet linked to a Supplier record. Ask a Store Administrator to
            assign your Supplier organization in User &amp; Access Management.
          </span>
        </div>
      )}

      {!isInternalView && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Submit Dispatch Notice */}
          {canSubmitDispatch && (
            <form
              onSubmit={handleDispatchSubmit}
              className="space-y-3 rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
            >
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4" />
                <h2 className="text-sm font-semibold">Submit Dispatch / Delivery Notice</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                  Assigned Purchase Order *
                </label>
                <select
                  value={poId}
                  onChange={(e) => setPoId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {eligiblePOs.length === 0 ? (
                    <option value="">No APPROVED / open POs assigned</option>
                  ) : (
                    eligiblePOs.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber} ({po.status}) → {po.warehouse.code}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Carrier / Courier *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="e.g. BlueDart Logistics"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Tracking / Challan Ref *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={trackingRef}
                    onChange={(e) => setTrackingRef(e.target.value)}
                    placeholder="e.g. CH-2026-991"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                  Dispatched Quantities Summary *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={dispatchQtyInfo}
                  onChange={(e) => setDispatchQtyInfo(e.target.value)}
                  placeholder="e.g. EL-PROX-101: 20 PCS, Lot B-204"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Expected dock arrival date..."
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <LoadingButton
                type="submit"
                disabled={eligiblePOs.length === 0 || !poId}
                loading={submitting}
                loadingText="Submitting..."
                className="w-full justify-center rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send Dispatch Notice (No Stock Change)</span>
              </LoadingButton>
            </form>
          )}

          {/* Assigned Purchase Orders */}
          <div
            className={`rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414] ${
              canSubmitDispatch ? "lg:col-span-7" : "lg:col-span-12"
            }`}
          >
            <h2 className="text-sm font-semibold">Assigned Purchase Orders</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">PO #</th>
                    <th className="px-3 py-2 font-semibold">Warehouse</th>
                    <th className="px-3 py-2 font-semibold">Items &amp; Received</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {purchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td className="px-3 py-2.5 font-mono font-medium">{po.poNumber}</td>
                      <td className="px-3 py-2.5">{po.warehouse.code}</td>
                      <td className="px-3 py-2.5">
                        {po.items
                          .map((i) => `${i.product.sku}: ${i.receivedAcceptedQty}/${i.orderedQty}`)
                          .join(", ")}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium dark:bg-[#242424]">
                          {po.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {currencySymbol}
                        {po.totalAmount.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ))}
                  {purchaseOrders.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                        No Purchase Orders assigned to your supplier record.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Dispatch History */}
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <h2 className="text-sm font-semibold">Dispatch Notifications History</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2 font-semibold">Dispatch #</th>
                <th className="px-3 py-2 font-semibold">PO #</th>
                {isInternalView && <th className="px-3 py-2 font-semibold">Supplier</th>}
                <th className="px-3 py-2 font-semibold">Carrier &amp; Ref</th>
                <th className="px-3 py-2 font-semibold">Quantities</th>
                <th className="px-3 py-2 font-semibold">Submitted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {dispatches.map((d) => (
                <tr key={d.id}>
                  <td className="px-3 py-2.5 font-mono font-medium">{d.dispatchNumber}</td>
                  <td className="px-3 py-2.5 font-mono">
                    {d.po.poNumber} ({d.po.status})
                  </td>
                  {isInternalView && (
                    <td className="px-3 py-2.5">{d.supplier?.name ?? "—"}</td>
                  )}
                  <td className="px-3 py-2.5">
                    {d.carrier} · <span className="font-mono">{d.trackingRef}</span>
                  </td>
                  <td className="px-3 py-2.5">{d.dispatchQtyInfo}</td>
                  <td className="px-3 py-2.5 text-zinc-500">
                    <FormattedDateTime value={d.createdAt} />
                  </td>
                </tr>
              ))}
              {dispatches.length === 0 && (
                <tr>
                  <td colSpan={isInternalView ? 6 : 5} className="px-3 py-6 text-center text-zinc-500">
                    No dispatch notices submitted yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
