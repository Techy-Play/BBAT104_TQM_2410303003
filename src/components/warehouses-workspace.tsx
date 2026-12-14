"use client";

import type { Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { ArrowRight, Building2, Check, Search, Send, Truck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { RejectReasonDialog } from "@/components/reject-reason-dialog";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";

export interface WarehouseCard {
  id: string;
  code: string;
  name: string;
  address: string | null;
  onHandUnits: number;
  onHandValuation: number;
  locations: Array<{ id: string; code: string; zone: string | null }>;
}

interface ActiveProductOption {
  id: string;
  sku: string;
  name: string;
  unit: string;
  stockByWarehouse?: Record<string, number>;
}

export interface TransferRow {
  id: string;
  transferNumber: string;
  status:
    | "REQUESTED"
    | "APPROVED"
    | "DISPATCHED"
    | "RECEIVED"
    | "RECEIVED_WITH_DISCREPANCY"
    | "REJECTED";
  requestedAt: string;
  approvedAt?: string | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  sourceWarehouse: { id: string; code: string; name: string };
  destinationWarehouse: { id: string; code: string; name: string };
  requestedBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
  dispatchedBy: { id: string; name: string; role: Role } | null;
  receivedBy: { id: string; name: string; role: Role } | null;
  items: Array<{
    id: string;
    productId: string;
    requestedQty: number;
    dispatchedQty: number;
    receivedQty: number;
    transitLossQty: number;
    discrepancyReason: string | null;
    product: {
      id: string;
      sku: string;
      name: string;
      unit: string;
      weightedAvgCost: number;
    };
  }>;
}

function makeKey(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function WarehousesWorkspace({
  currentUserId,
  userRole,
  permissions,
  currencySymbol,
  warehouses,
  activeProducts,
  initialTransfers,
}: {
  currentUserId: string;
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  warehouses: WarehouseCard[];
  activeProducts: ActiveProductOption[];
  initialTransfers: TransferRow[];
}) {
  const router = useRouter();
  const { pushToast } = useAppUi();

  const canRequest = hasPermission(userRole, PERMISSIONS.TRANSFER_REQUEST, permissions);
  const canApprove = hasPermission(userRole, PERMISSIONS.TRANSFER_APPROVE, permissions);
  const canDispatchOrReceive = hasPermission(
    userRole,
    PERMISSIONS.TRANSFER_DISPATCH_RECEIVE,
    permissions,
  );

  const [transfers, setTransfers] = useState<TransferRow[]>(initialTransfers);
  const [sourceWhId, setSourceWhId] = useState(warehouses[0]?.id ?? "");
  const [destWhId, setDestWhId] = useState(warehouses[1]?.id ?? warehouses[0]?.id ?? "");
  const [productSearch, setProductSearch] = useState("");
  const [selectedItems, setSelectedItems] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [trfKey, setTrfKey] = useState(() => makeKey("trf"));
  const [creating, setCreating] = useState(false);
  const [busyTrfId, setBusyTrfId] = useState<string | null>(null);
  const [rejectTargetTrf, setRejectTargetTrf] = useState<TransferRow | null>(null);

  // Receive modal state
  const [receivingTrf, setReceivingTrf] = useState<TransferRow | null>(null);
  const [receiveLines, setReceiveLines] = useState<
    Record<string, { receivedQty: string; discrepancyReason: string }>
  >({});
  const [submittingReceive, setSubmittingReceive] = useState(false);

  const reloadTransfers = useCallback(async () => {
    const res = await fetch("/api/warehouses/transfers", { cache: "no-store" });
    if (res.ok) {
      setTransfers((await res.json()).transfers);
    }
    router.refresh();
  }, [router]);

  const filteredActiveProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return activeProducts;
    return activeProducts.filter(
      (p) => p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }, [activeProducts, productSearch]);

  const selectedList = useMemo(
    () =>
      Object.entries(selectedItems).map(([productId, rawQty]) => ({
        productId,
        requestedQty: Number(rawQty),
      })),
    [selectedItems],
  );

  const totalSelectedUnits = useMemo(
    () =>
      selectedList.reduce(
        (sum, it) => sum + (Number.isFinite(it.requestedQty) && it.requestedQty > 0 ? it.requestedQty : 0),
        0,
      ),
    [selectedList],
  );

  function toggleProduct(productId: string) {
    setSelectedItems((prev) => {
      if (productId in prev) {
        const next = { ...prev };
        delete next[productId];
        return next;
      }
      return { ...prev, [productId]: "1" };
    });
  }

  function updateSelectedQty(productId: string, value: string) {
    setSelectedItems((prev) => ({
      ...prev,
      [productId]: value,
    }));
  }

  const inTransitUnits = transfers
    .filter((t) => t.status === "DISPATCHED")
    .reduce(
      (sum, t) =>
        sum +
        t.items.reduce(
          (isum, it) => isum + Math.max(0, it.dispatchedQty - it.receivedQty - it.transitLossQty),
          0,
        ),
      0,
    );

  const inTransitValuation = transfers
    .filter((t) => t.status === "DISPATCHED")
    .reduce(
      (sum, t) =>
        sum +
        t.items.reduce(
          (isum, it) =>
            isum +
            Math.max(0, it.dispatchedQty - it.receivedQty - it.transitLossQty) *
              it.product.weightedAvgCost,
          0,
        ),
      0,
    );

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (selectedList.length === 0) {
      pushToast({
        type: "error",
        title: "No items selected",
        message: "Select at least one product using the checkboxes.",
      });
      return;
    }
    const invalidItem = selectedList.find(
      (it) => !Number.isInteger(it.requestedQty) || it.requestedQty < 1,
    );
    if (invalidItem) {
      pushToast({
        type: "error",
        title: "Invalid quantity",
        message: "Every selected product must have a whole-number quantity of at least 1.",
      });
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/warehouses/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceWarehouseId: sourceWhId,
          destinationWarehouseId: destWhId,
          idempotencyKey: trfKey,
          notes,
          items: selectedList,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Transfer failed", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Transfer requested",
        message: `${data.transfer.transferNumber} (${selectedList.length} item${selectedList.length === 1 ? "" : "s"})`,
      });
      setSelectedItems({});
      setProductSearch("");
      setNotes("");
      setTrfKey(makeKey("trf"));
      await reloadTransfers();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to request transfer." });
    } finally {
      setCreating(false);
    }
  }

  async function handleApprove(
    id: string,
    decision: "APPROVE" | "REJECT",
    rejectionReason?: string,
  ): Promise<string | null> {
    setBusyTrfId(id);
    try {
      const res = await fetch(`/api/warehouses/transfers/${id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update transfer.";
        pushToast({ type: "error", title: "Action rejected", message: msg });
        return msg;
      }
      pushToast({
        type: "success",
        title: decision === "APPROVE" ? "Transfer approved" : "Transfer rejected",
        message: data.transfer.transferNumber,
      });
      await reloadTransfers();
      return null;
    } finally {
      setBusyTrfId(null);
    }
  }

  async function handleDispatch(id: string) {
    setBusyTrfId(id);
    try {
      const res = await fetch(`/api/warehouses/transfers/${id}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dispatchIdempotencyKey: makeKey("dsp") }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Dispatch failed", message: data.error });
        return;
      }
      pushToast({
        type: "info",
        title: "Stock dispatched (In-Transit)",
        message: data.transfer.transferNumber,
      });
      await reloadTransfers();
    } finally {
      setBusyTrfId(null);
    }
  }

  function openReceiveModal(t: TransferRow) {
    const map: typeof receiveLines = {};
    for (const it of t.items) {
      map[it.id] = { receivedQty: String(it.dispatchedQty), discrepancyReason: "" };
    }
    setReceiveLines(map);
    setReceivingTrf(t);
  }

  async function handleConfirmReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingTrf) return;

    setSubmittingReceive(true);
    try {
      const items = receivingTrf.items.map((it) => ({
        transferItemId: it.id,
        receivedQty: Number(receiveLines[it.id]?.receivedQty ?? 0),
        discrepancyReason: receiveLines[it.id]?.discrepancyReason ?? "",
      }));

      const res = await fetch(`/api/warehouses/transfers/${receivingTrf.id}/receive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiveIdempotencyKey: makeKey("rec"),
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Receipt failed", message: data.error });
        return;
      }
      pushToast({
        type:
          data.transfer.status === "RECEIVED_WITH_DISCREPANCY" ? "info" : "success",
        title:
          data.transfer.status === "RECEIVED_WITH_DISCREPANCY"
            ? "Received with transit loss logged"
            : "Transfer received cleanly",
        message: data.transfer.transferNumber,
      });
      setReceivingTrf(null);
      await reloadTransfers();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to confirm receipt." });
    } finally {
      setSubmittingReceive(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            Warehouses &amp; Inter-Warehouse Transfers
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
            4-stage transfer lifecycle (Requested → Approved → Dispatched In-Transit → Destination
            Receipt) with separate On-Hand vs. In-Transit valuation tracking.
          </p>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--secondary)] px-4 py-2 text-xs">
          <div className="font-medium text-sky-700 dark:text-sky-300">
            Active In-Transit Stock (DEC-17)
          </div>
          <div className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400">
            {inTransitUnits} units ({currencySymbol}
            {inTransitValuation.toLocaleString("en-IN", { maximumFractionDigits: 0 })})
          </div>
        </div>
      </div>

      {/* Warehouse Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {warehouses.map((w) => (
          <div
            key={w.id}
            className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-[var(--foreground)]">{w.code}</span>
              <Building2 className="h-4 w-4 text-zinc-400" />
            </div>
            <h2 className="mt-1 text-sm font-semibold">{w.name}</h2>
            <p className="mt-0.5 text-[11px] text-zinc-500">{w.address ?? "Active facility"}</p>
            <div className="mt-3 flex items-baseline justify-between border-t border-zinc-100 pt-3 text-xs dark:border-[#292929]">
              <span className="font-mono font-semibold">{w.onHandUnits} units</span>
              <span className="font-mono text-zinc-600 dark:text-[#A3A3A3]">
                {currencySymbol}
                {w.onHandValuation.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {w.locations.map((loc) => (
                <span
                  key={loc.id}
                  className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-[#1B1B1B] dark:text-[#A3A3A3]"
                >
                  {loc.code}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {canRequest && (
          <form
            onSubmit={handleCreateTransfer}
            className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4 dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-[var(--foreground)]" />
              <h2 className="text-sm font-semibold">Request Stock Transfer</h2>
            </div>

            <div>
              <label className="block text-xs font-medium">Source Warehouse *</label>
              <select
                value={sourceWhId}
                onChange={(e) => setSourceWhId(e.target.value)}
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
              <label className="block text-xs font-medium">Destination Warehouse *</label>
              <select
                value={destWhId}
                onChange={(e) => setDestWhId(e.target.value)}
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
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium">
                  Active Products * ({selectedList.length} selected · {totalSelectedUnits} units)
                </label>
                {selectedList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItems({})}
                    className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-[#A3A3A3] dark:hover:text-[#F5F5F5]"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter items by SKU or name..."
                  className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <div className="mt-2 max-h-56 divide-y divide-zinc-200 overflow-y-auto rounded-md border border-zinc-200 dark:divide-[#292929] dark:border-[#292929]">
                {filteredActiveProducts.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[11px] text-zinc-500">
                    No active products match &ldquo;{productSearch}&rdquo;.
                  </div>
                ) : (
                  filteredActiveProducts.map((p) => {
                    const checked = p.id in selectedItems;
                    const sourceAvail = p.stockByWarehouse?.[sourceWhId] ?? 0;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 text-xs transition-colors ${
                          checked ? "bg-zinc-50 dark:bg-[#1B1B1B]" : ""
                        }`}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProduct(p.id)}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-300 dark:border-[#404040]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-zinc-900 dark:text-[#F5F5F5]">
                              {p.name}
                            </span>
                            <span className="block font-mono text-[10px] text-zinc-500 dark:text-[#A3A3A3]">
                              {p.sku} · {sourceAvail} {p.unit} in source
                            </span>
                          </span>
                        </label>
                        {checked && (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-zinc-500">Qty</span>
                            <input
                              type="number"
                              min="1"
                              required
                              aria-label={`Requested quantity for ${p.name}`}
                              value={selectedItems[p.id]}
                              onChange={(e) => updateSelectedQty(p.id, e.target.value)}
                              className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Branch stock balancing"
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <LoadingButton
              type="submit"
              loading={creating}
              loadingText="Submitting..."
              className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
            >
              Submit Transfer Request
            </LoadingButton>
          </form>
        )}

        <div
          className={`rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414] ${
            canRequest ? "lg:col-span-8" : "lg:col-span-12"
          }`}
        >
          <h2 className="text-sm font-semibold">Transfer Lifecycle Queue</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2">Transfer #</th>
                  <th className="px-3 py-2">Route &amp; Items</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Workflow Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {transfers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                      No warehouse transfers recorded yet.
                    </td>
                  </tr>
                ) : (
                  transfers.map((t) => {
                    const canApproveThis =
                      canApprove &&
                      t.status === "REQUESTED" &&
                      t.requestedBy.id !== currentUserId;
                    return (
                      <tr key={t.id}>
                        <td className="px-3 py-2.5 align-top">
                          <div className="font-mono font-semibold">{t.transferNumber}</div>
                          <div className="text-[11px] text-zinc-500">
                            By {t.requestedBy.name}
                          </div>
                          <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                            Req: <FormattedDateTime value={t.requestedAt} />
                          </div>
                          {t.approvedAt && (
                            <div className="text-[10px] text-zinc-500 dark:text-[#737373]">
                              Appr: <FormattedDateTime value={t.approvedAt} />
                            </div>
                          )}
                          {t.dispatchedAt && (
                            <div className="text-[10px] text-zinc-500 dark:text-[#737373]">
                              Disp: <FormattedDateTime value={t.dispatchedAt} />
                            </div>
                          )}
                          {t.receivedAt && (
                            <div className="text-[10px] text-zinc-500 dark:text-[#737373]">
                              Rec: <FormattedDateTime value={t.receivedAt} />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <div className="flex items-center gap-1 font-mono font-semibold">
                            <span>{t.sourceWarehouse.code}</span>
                            <ArrowRight className="h-3 w-3" />
                            <span>{t.destinationWarehouse.code}</span>
                          </div>
                          {t.items.map((it) => (
                            <div key={it.id} className="font-mono text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
                              {it.product.sku}: req {it.requestedQty}
                              {it.dispatchedQty > 0 ? ` / disp ${it.dispatchedQty}` : ""}
                              {it.receivedQty > 0 ? ` / rec ${it.receivedQty}` : ""}
                              {it.transitLossQty > 0 ? ` / LOSS ${it.transitLossQty}` : ""}
                            </div>
                          ))}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                              t.status === "RECEIVED"
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : t.status === "DISPATCHED"
                                  ? "border border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300"
                                  : t.status === "RECEIVED_WITH_DISCREPANCY" || t.status === "REJECTED"
                                    ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                                    : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right align-top">
                          {t.status === "REQUESTED" && canApproveThis && (
                            <div className="inline-flex gap-1.5">
                              <LoadingButton
                                type="button"
                                loading={busyTrfId === t.id}
                                loadingText="..."
                                onClick={() => void handleApprove(t.id, "APPROVE")}
                                className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3 w-3" /> Approve
                              </LoadingButton>
                              <LoadingButton
                                type="button"
                                loading={busyTrfId === t.id}
                                loadingText="..."
                                onClick={() => setRejectTargetTrf(t)}
                                className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                              >
                                <X className="h-3 w-3" /> Reject
                              </LoadingButton>
                            </div>
                          )}
                          {t.status === "REQUESTED" && t.requestedBy.id === currentUserId && (
                            <span className="text-[11px] text-zinc-400">
                              Self-approval blocked
                            </span>
                          )}
                          {t.status === "APPROVED" && canDispatchOrReceive && (
                            <LoadingButton
                              type="button"
                              loading={busyTrfId === t.id}
                              loadingText="Dispatching..."
                              onClick={() => void handleDispatch(t.id)}
                              className="rounded bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-foreground)] hover:opacity-90"
                            >
                              <Send className="h-3 w-3" /> Dispatch
                            </LoadingButton>
                          )}
                          {t.status === "DISPATCHED" && canDispatchOrReceive && (
                            <button
                              type="button"
                              onClick={() => openReceiveModal(t)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3 w-3" /> Confirm Receipt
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

      {/* Confirm Destination Receipt Modal */}
      {receivingTrf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleConfirmReceive}
            className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <h2 className="text-base font-semibold">
              Confirm Destination Receipt — {receivingTrf.transferNumber}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              {receivingTrf.sourceWarehouse.code} → {receivingTrf.destinationWarehouse.code}. Any
              shortfall vs. dispatched quantity is recorded as transit loss.
            </p>

            <div className="mt-4 space-y-3">
              {receivingTrf.items.map((it) => {
                const state = receiveLines[it.id]!;
                const loss = it.dispatchedQty - Number(state.receivedQty || 0);
                return (
                  <div
                    key={it.id}
                    className="space-y-2 rounded-lg border border-zinc-200 p-3 text-xs dark:border-[#292929]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">
                        {it.product.sku} (Dispatched: {it.dispatchedQty})
                      </span>
                      <input
                        type="number"
                        min="0"
                        max={it.dispatchedQty}
                        required
                        value={state.receivedQty}
                        onChange={(e) =>
                          setReceiveLines((prev) => ({
                            ...prev,
                            [it.id]: { ...state, receivedQty: e.target.value },
                          }))
                        }
                        className="w-24 rounded border border-zinc-300 px-2 py-1 text-right font-mono dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    {loss > 0 && (
                      <div>
                        <label className="block text-[11px] font-medium text-rose-600">
                          Transit Loss ({loss} units) — Mandatory Reason * (min 5 chars)
                        </label>
                        <input
                          type="text"
                          required
                          minLength={5}
                          value={state.discrepancyReason}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [it.id]: { ...state, discrepancyReason: e.target.value },
                            }))
                          }
                          placeholder="Damaged / missing in transit"
                          className="mt-1 w-full rounded border border-rose-300 px-2.5 py-1.5 dark:border-rose-900 dark:bg-[#111111]"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReceivingTrf(null)}
                className="rounded border border-zinc-300 px-4 py-2 text-xs dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={submittingReceive}
                loadingText="Posting Receipt..."
                className="rounded bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
              >
                Confirm Receipt
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      <RejectReasonDialog
        open={rejectTargetTrf !== null}
        title={`Reject Stock Transfer ${rejectTargetTrf?.transferNumber ?? ""}`}
        subtitle="Provide a clear reason for rejecting this inter-warehouse transfer."
        confirmLabel="Confirm Transfer Rejection"
        loading={rejectTargetTrf !== null && busyTrfId === rejectTargetTrf.id}
        onClose={() => setRejectTargetTrf(null)}
        onConfirm={async (reason) => {
          if (!rejectTargetTrf) return null;
          const err = await handleApprove(rejectTargetTrf.id, "REJECT", reason);
          if (!err) setRejectTargetTrf(null);
          return err;
        }}
      />
    </div>
  );
}
