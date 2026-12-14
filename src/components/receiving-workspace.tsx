"use client";

import type { Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { AlertTriangle, CheckCircle2, ClipboardList, PackageCheck } from "lucide-react";
import { useCallback, useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";

export interface ReceivablePoRow {
  id: string;
  poNumber: string;
  status: string;
  supplier: { code: string; name: string };
  warehouse: { code: string; name: string };
  items: Array<{
    id: string;
    productId: string;
    orderedQty: number;
    receivedAcceptedQty: number;
    unitCost: number;
    product: { sku: string; name: string; unit: string };
  }>;
  dispatches?: Array<{
    id: string;
    dispatchNumber: string;
    carrier: string;
    trackingRef: string;
    dispatchQtyInfo: string;
  }>;
}

export interface GrnRow {
  id: string;
  grnNumber: string;
  status: "CONFIRMED" | "DISCREPANCY_PENDING" | "DISCREPANCY_RESOLVED";
  receivedAt: string;
  verifiedAt: string | null;
  po: {
    id: string;
    poNumber: string;
    status: string;
    supplier: { code: string; name: string };
  };
  warehouse: { id: string; code: string; name: string };
  receivedBy: { id: string; name: string; role: Role };
  verifiedBy: { id: string; name: string; role: Role } | null;
  items: Array<{
    id: string;
    orderedQtySnapshot: number;
    receivedQty: number;
    acceptedQty: number;
    damagedQty: number;
    rejectedQty: number;
    excessQty: number;
    discrepancyStatus: string;
    excessDecision: string;
    defectDecision: string;
    discrepancyNotes: string | null;
    batchNumber: string | null;
    product: { id: string; sku: string; name: string; unit: string };
  }>;
}

function makeKey(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ReceivingWorkspace({
  currentUserId,
  userRole,
  permissions,
  initialPos,
  initialGrns,
}: {
  currentUserId: string;
  userRole: Role;
  permissions?: string[];
  initialPos: ReceivablePoRow[];
  initialGrns: GrnRow[];
}) {
  const { pushToast } = useAppUi();
  const canReceive = hasPermission(userRole, PERMISSIONS.GRN_RECEIVE, permissions);
  const canVerifyDiscrepancy = hasPermission(
    userRole,
    PERMISSIONS.GRN_VERIFY_DISCREPANCY,
    permissions,
  );

  const [pos, setPos] = useState<ReceivablePoRow[]>(initialPos);
  const [grns, setGrns] = useState<GrnRow[]>(initialGrns);

  const [selectedPoId, setSelectedPoId] = useState(initialPos[0]?.id ?? "");
  const [lineInputs, setLineInputs] = useState<
    Record<
      string,
      {
        acceptedQty: string;
        damagedQty: string;
        rejectedQty: string;
        excessQty: string;
        batchNumber: string;
        notes: string;
      }
    >
  >({});
  const [grnNotes, setGrnNotes] = useState("");
  const [grnKey, setGrnKey] = useState(() => makeKey("grn"));
  const [submittingGrn, setSubmittingGrn] = useState(false);

  // Discrepancy verification modal state
  const [verifyingGrn, setVerifyingGrn] = useState<GrnRow | null>(null);
  const [verifyChoices, setVerifyChoices] = useState<
    Record<
      string,
      {
        excessDecision: "APPROVED_INTO_STOCK" | "RETURNED_TO_SUPPLIER";
        defectDecision: "RETURNED_TO_SUPPLIER" | "WRITTEN_OFF";
        discrepancyNotes: string;
      }
    >
  >({});
  const [verifying, setVerifying] = useState(false);

  const reloadAll = useCallback(async () => {
    const [poRes, grnRes] = await Promise.all([
      fetch("/api/purchases/orders"),
      fetch("/api/receiving/grn"),
    ]);
    if (poRes.ok) {
      const allPos = (await poRes.json()).purchaseOrders as ReceivablePoRow[];
      const openPos = allPos.filter(
        (p) => p.status === "APPROVED" || p.status === "PARTIALLY_RECEIVED",
      );
      setPos(openPos);
      if (!openPos.some((p) => p.id === selectedPoId)) {
        setSelectedPoId(openPos[0]?.id ?? "");
      }
    }
    if (grnRes.ok) {
      setGrns((await grnRes.json()).goodsReceipts);
    }
  }, [selectedPoId]);

  const selectedPo = pos.find((p) => p.id === selectedPoId);

  function getLine(poItemId: string, remaining: number) {
    return (
      lineInputs[poItemId] ?? {
        acceptedQty: String(remaining),
        damagedQty: "0",
        rejectedQty: "0",
        excessQty: "0",
        batchNumber: "",
        notes: "",
      }
    );
  }

  function updateLine(poItemId: string, remaining: number, patch: Partial<ReturnType<typeof getLine>>) {
    const current = getLine(poItemId, remaining);
    setLineInputs((prev) => ({
      ...prev,
      [poItemId]: { ...current, ...patch },
    }));
  }

  async function handleSubmitGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPo) return;

    const items = selectedPo.items
      .map((it) => {
        const remaining = Math.max(0, it.orderedQty - it.receivedAcceptedQty);
        const inp = getLine(it.id, remaining);
        const acceptedQty = Number(inp.acceptedQty || 0);
        const damagedQty = Number(inp.damagedQty || 0);
        const rejectedQty = Number(inp.rejectedQty || 0);
        const excessQty = Number(inp.excessQty || 0);
        const receivedQty = acceptedQty + damagedQty + rejectedQty + excessQty;
        return {
          poItemId: it.id,
          receivedQty,
          acceptedQty,
          damagedQty,
          rejectedQty,
          excessQty,
          batchNumber: inp.batchNumber,
          discrepancyNotes: inp.notes,
        };
      })
      .filter((it) => it.receivedQty > 0);

    if (items.length === 0) {
      pushToast({
        type: "error",
        title: "No quantities entered",
        message: "Enter received quantities for at least one line.",
      });
      return;
    }

    setSubmittingGrn(true);
    try {
      const res = await fetch("/api/receiving/grn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poId: selectedPo.id,
          idempotencyKey: grnKey,
          notes: grnNotes,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "GRN rejected", message: data.error });
        return;
      }
      pushToast({
        type: data.goodsReceipt.status === "DISCREPANCY_PENDING" ? "info" : "success",
        title:
          data.goodsReceipt.status === "DISCREPANCY_PENDING"
            ? "GRN recorded — discrepancy pending verification"
            : "GRN confirmed & stock updated",
        message: data.goodsReceipt.grnNumber,
      });
      setLineInputs({});
      setGrnNotes("");
      setGrnKey(makeKey("grn"));
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to submit GRN." });
    } finally {
      setSubmittingGrn(false);
    }
  }

  function openVerifyModal(grn: GrnRow) {
    const defaults: typeof verifyChoices = {};
    for (const item of grn.items) {
      if (item.discrepancyStatus === "PENDING_VERIFICATION") {
        defaults[item.id] = {
          excessDecision: "RETURNED_TO_SUPPLIER",
          defectDecision: "RETURNED_TO_SUPPLIER",
          discrepancyNotes: item.discrepancyNotes ?? "",
        };
      }
    }
    setVerifyChoices(defaults);
    setVerifyingGrn(grn);
  }

  async function handleSubmitVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyingGrn) return;

    const resolutions = verifyingGrn.items
      .filter((it) => it.discrepancyStatus === "PENDING_VERIFICATION")
      .map((it) => {
        const choice = verifyChoices[it.id]!;
        return {
          grnItemId: it.id,
          ...(it.excessQty > 0 ? { excessDecision: choice.excessDecision } : {}),
          ...(it.damagedQty + it.rejectedQty > 0
            ? { defectDecision: choice.defectDecision }
            : {}),
          discrepancyNotes: choice.discrepancyNotes,
          logDefect: true,
        };
      });

    setVerifying(true);
    try {
      const res = await fetch(`/api/receiving/grn/${verifyingGrn.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolutions }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Verification failed", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "GRN discrepancy verified",
        message: data.goodsReceipt.grnNumber,
      });
      setVerifyingGrn(null);
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to verify GRN." });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
          Goods Receiving (GRN) &amp; Discrepancy Verification
        </h1>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
          Supports partial deliveries, idempotency protection, automatic Global WAC recalculation on
          accepted quantities, and supervisory verification for damaged, rejected, or excess items.
        </p>
      </div>

      {canReceive && (
        <form
          onSubmit={handleSubmitGrn}
          className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-4 w-4 text-[var(--foreground)]" />
              <h2 className="text-sm font-semibold">Record Physical Goods Receipt (GRN)</h2>
            </div>
            <select
              aria-label="Select approved purchase order"
              value={selectedPoId}
              onChange={(e) => {
                setSelectedPoId(e.target.value);
                setLineInputs({});
              }}
              className="min-w-72 rounded-md border border-zinc-300 px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="">Select approved / partially received PO...</option>
              {pos.map((po) => (
                <option key={po.id} value={po.id}>
                  {po.poNumber} — {po.supplier.name} → {po.warehouse.code} ({po.status})
                  {po.dispatches && po.dispatches.length > 0
                    ? ` [${po.dispatches.length} vendor dispatch notice]`
                    : ""}
                </option>
              ))}
            </select>
          </div>

          {selectedPo?.dispatches && selectedPo.dispatches.length > 0 && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
              <span className="font-semibold">Incoming Supplier Dispatch Alert:</span>{" "}
              {selectedPo.dispatches
                .map(
                  (d) =>
                    `${d.dispatchNumber} via ${d.carrier} (Ref: ${d.trackingRef} — ${d.dispatchQtyInfo})`,
                )
                .join(" | ")}
              . Will transition to <span className="font-mono font-semibold">RECEIVED_BY_WAREHOUSE</span>{" "}
              on GRN confirmation.
            </div>
          )}

          {!selectedPo ? (
            <p className="rounded-lg border border-dashed border-zinc-200 p-6 text-center text-xs text-zinc-500 dark:border-[#292929]">
              No approved or partially received purchase orders are waiting for delivery.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-[#292929]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-zinc-50 text-zinc-600 dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                    <tr>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">Remaining / Ordered</th>
                      <th className="px-3 py-2">Accepted</th>
                      <th className="px-3 py-2">Damaged</th>
                      <th className="px-3 py-2">Rejected</th>
                      <th className="px-3 py-2">Excess</th>
                      <th className="px-3 py-2">Batch (Opt.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                    {selectedPo.items.map((it) => {
                      const remaining = Math.max(0, it.orderedQty - it.receivedAcceptedQty);
                      const inp = getLine(it.id, remaining);
                      return (
                        <tr key={it.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-semibold">{it.product.sku}</div>
                            <div className="text-[11px] text-zinc-500">{it.product.name}</div>
                          </td>
                          <td className="px-3 py-2.5 font-mono">
                            <strong>{remaining}</strong> / {it.orderedQty} {it.product.unit}
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              max={remaining}
                              value={inp.acceptedQty}
                              onChange={(e) =>
                                updateLine(it.id, remaining, { acceptedQty: e.target.value })
                              }
                              className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              value={inp.damagedQty}
                              onChange={(e) =>
                                updateLine(it.id, remaining, { damagedQty: e.target.value })
                              }
                              className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              value={inp.rejectedQty}
                              onChange={(e) =>
                                updateLine(it.id, remaining, { rejectedQty: e.target.value })
                              }
                              className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              value={inp.excessQty}
                              onChange={(e) =>
                                updateLine(it.id, remaining, { excessQty: e.target.value })
                              }
                              className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={inp.batchNumber}
                              onChange={(e) =>
                                updateLine(it.id, remaining, { batchNumber: e.target.value })
                              }
                              placeholder="B-2026-01"
                              className="w-28 rounded border border-zinc-300 px-2 py-1 text-xs dark:border-[#292929] dark:bg-[#111111]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  value={grnNotes}
                  onChange={(e) => setGrnNotes(e.target.value)}
                  placeholder="Delivery challan / inspection notes (optional)"
                  className="min-w-72 flex-1 rounded-md border border-zinc-300 px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
                <LoadingButton
                  type="submit"
                  loading={submittingGrn}
                  loadingText="Confirming GRN..."
                  className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
                >
                  Confirm GRN &amp; Post Accepted Stock
                </LoadingButton>
              </div>
            </>
          )}
        </form>
      )}

      {/* GRN History & Discrepancy Verification */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-zinc-600" />
          <h2 className="text-sm font-semibold">Goods Receipt Notes (GRNs)</h2>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2">GRN #</th>
                <th className="px-3 py-2">PO &amp; Supplier</th>
                <th className="px-3 py-2">Received Breakdown</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Discrepancy Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {grns.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                    No GRNs recorded yet.
                  </td>
                </tr>
              ) : (
                grns.map((g) => {
                  const canVerifyThis =
                    canVerifyDiscrepancy &&
                    g.status === "DISCREPANCY_PENDING" &&
                    g.receivedBy.id !== currentUserId;
                  return (
                    <tr key={g.id}>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-mono font-semibold">{g.grnNumber}</div>
                        <div className="text-[11px] text-zinc-500">
                          By {g.receivedBy.name}
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                          <FormattedDateTime value={g.receivedAt} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-mono">{g.po.poNumber}</div>
                        <div className="text-[11px] text-zinc-500">
                          {g.po.supplier.name} → {g.warehouse.code}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top font-mono text-[11px]">
                        {g.items.map((it) => (
                          <div key={it.id}>
                            {it.product.sku}: +{it.acceptedQty} ok
                            {it.damagedQty > 0 ? ` | ${it.damagedQty} dmg` : ""}
                            {it.rejectedQty > 0 ? ` | ${it.rejectedQty} rej` : ""}
                            {it.excessQty > 0 ? ` | ${it.excessQty} excess` : ""}
                          </div>
                        ))}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                            g.status === "CONFIRMED" || g.status === "DISCREPANCY_RESOLVED"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          }`}
                        >
                          {g.status === "DISCREPANCY_PENDING" ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {g.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top">
                        {g.status === "DISCREPANCY_PENDING" ? (
                          canVerifyThis ? (
                            <button
                              type="button"
                              onClick={() => openVerifyModal(g)}
                              className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                            >
                              Verify Discrepancy
                            </button>
                          ) : (
                            <span className="text-[11px] text-zinc-400">
                              {g.receivedBy.id === currentUserId
                                ? "Self-verification blocked"
                                : "Awaiting IM / Admin"}
                            </span>
                          )
                        ) : (
                          <span className="text-[11px] text-zinc-500">
                            {g.verifiedBy ? `Verified: ${g.verifiedBy.name}` : "Clean Receipt"}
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

      {/* Discrepancy Verification Modal */}
      {verifyingGrn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSubmitVerify}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <h2 className="text-base font-semibold">
              Verify Discrepancy — {verifyingGrn.grnNumber}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Accepted items were already posted. Choose final resolution for damaged, rejected, or
              excess quantities.
            </p>

            <div className="mt-4 space-y-3">
              {verifyingGrn.items
                .filter((it) => it.discrepancyStatus === "PENDING_VERIFICATION")
                .map((it) => {
                  const choice = verifyChoices[it.id]!;
                  return (
                    <div
                      key={it.id}
                      className="space-y-2 rounded-lg border border-zinc-200 p-3 text-xs dark:border-[#292929]"
                    >
                      <div className="font-mono font-semibold">
                        {it.product.sku} — {it.product.name}
                      </div>
                      {it.excessQty > 0 && (
                        <div>
                          <label className="block font-medium">
                            Excess Qty ({it.excessQty}) Resolution *
                          </label>
                          <select
                            value={choice.excessDecision}
                            onChange={(e) =>
                              setVerifyChoices((prev) => ({
                                ...prev,
                                [it.id]: {
                                  ...choice,
                                  excessDecision: e.target.value as
                                    | "APPROVED_INTO_STOCK"
                                    | "RETURNED_TO_SUPPLIER",
                                },
                              }))
                            }
                            className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
                          >
                            <option value="RETURNED_TO_SUPPLIER">Return Excess to Supplier</option>
                            <option value="APPROVED_INTO_STOCK">
                              Approve Excess Into Stock (+WAC &amp; GRN_IN)
                            </option>
                          </select>
                        </div>
                      )}
                      {it.damagedQty + it.rejectedQty > 0 && (
                        <div>
                          <label className="block font-medium">
                            Damaged ({it.damagedQty}) / Rejected ({it.rejectedQty}) Resolution *
                          </label>
                          <select
                            value={choice.defectDecision}
                            onChange={(e) =>
                              setVerifyChoices((prev) => ({
                                ...prev,
                                [it.id]: {
                                  ...choice,
                                  defectDecision: e.target.value as
                                    | "RETURNED_TO_SUPPLIER"
                                    | "WRITTEN_OFF",
                                },
                              }))
                            }
                            className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
                          >
                            <option value="RETURNED_TO_SUPPLIER">Return to Supplier</option>
                            <option value="WRITTEN_OFF">Write Off &amp; Log TQM Defect</option>
                          </select>
                        </div>
                      )}
                      <input
                        type="text"
                        value={choice.discrepancyNotes}
                        onChange={(e) =>
                          setVerifyChoices((prev) => ({
                            ...prev,
                            [it.id]: { ...choice, discrepancyNotes: e.target.value },
                          }))
                        }
                        placeholder="Verification remarks"
                        className="w-full rounded border border-zinc-300 px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                  );
                })}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVerifyingGrn(null)}
                className="rounded border border-zinc-300 px-4 py-2 text-xs dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={verifying}
                loadingText="Resolving..."
                className="rounded bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-700"
              >
                Confirm Verification
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
