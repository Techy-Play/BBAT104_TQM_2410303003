"use client";

import type { AdjustmentType, Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  History,
  PackageMinus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";
import { RejectReasonDialog } from "@/components/reject-reason-dialog";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { ResponsiveResizableSplit } from "@/components/ui/resizable";
import type { ReconciliationSummary } from "@/server/reconciliation";

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface ActiveProductOption {
  id: string;
  sku: string;
  name: string;
  unit: string;
  weightedAvgCost: number;
  status: string;
  stockBalances: Array<{ warehouseId: string; quantityOnHand: number }>;
}

export interface IssueRow {
  id: string;
  issueNumber: string;
  recipientDepartment: string;
  recipientName: string | null;
  status: "PENDING_APPROVAL" | "COMPLETED" | "REJECTED";
  requiresApproval: boolean;
  rejectionReason: string | null;
  totalQty: number;
  totalEstimatedValue: number;
  issuedAt: string;
  warehouse: { id: string; code: string; name: string };
  issuedBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
  items: Array<{
    id: string;
    productId: string;
    issuedQty: number;
    returnedQty: number;
    unitCost: number;
    product: { id: string; sku: string; name: string; unit: string };
  }>;
}

export interface ReturnRow {
  id: string;
  returnNumber: string;
  reason: string;
  returnedAt: string;
  issue: { issueNumber: string; recipientDepartment: string };
  warehouse: { code: string; name: string };
  returnedBy: { name: string; role: Role };
  items: Array<{
    id: string;
    returnQty: number;
    product: { sku: string; name: string; unit: string };
  }>;
}

export interface AdjustmentRow {
  id: string;
  adjNumber: string;
  type: AdjustmentType;
  quantity: number;
  estimatedValue: number;
  requiresAdminApproval: boolean;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  warehouse: { id: string; code: string; name: string };
  product: { id: string; sku: string; name: string; unit: string };
  requestedBy: { id: string; name: string; role: Role };
  approvedBy: { id: string; name: string; role: Role } | null;
}

export interface LedgerRow {
  id: string;
  movementNumber: string;
  type: string;
  quantityDelta: number;
  auditQty: number | null;
  previousStock: number;
  resultingStock: number;
  referenceCode: string;
  reason: string;
  createdAt: string;
  product: { sku: string; name: string; unit: string };
  warehouse: { code: string; name: string };
  performedBy: { name: string; role: Role };
  approvedBy: { name: string; role: Role } | null;
}

interface InventoryWorkspaceProps {
  currentUserId: string;
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  thresholds: {
    issueQtyThreshold: number;
    issueValueThreshold: number;
    adjustmentQtyThreshold: number;
    adjustmentValueThreshold: number;
  };
  warehouses: WarehouseOption[];
  products: ActiveProductOption[];
  initialIssues: IssueRow[];
  initialReturns: ReturnRow[];
  initialAdjustments: AdjustmentRow[];
  initialMovements: LedgerRow[];
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function InventoryWorkspace({
  currentUserId,
  userRole,
  permissions,
  currencySymbol,
  thresholds,
  warehouses,
  products,
  initialIssues,
  initialReturns,
  initialAdjustments,
  initialMovements,
}: InventoryWorkspaceProps) {
  const { pushToast } = useAppUi();
  const [tab, setTab] = useState<"issues" | "returns" | "adjustments" | "ledger" | "reconcile">(
    "issues",
  );

  const canIssueOrReturn =
    hasPermission(userRole, PERMISSIONS.ISSUE_CREATE, permissions) ||
    hasPermission(userRole, PERMISSIONS.RETURN_CREATE, permissions) ||
    hasPermission(userRole, PERMISSIONS.ADJUSTMENT_REQUEST, permissions);
  const canApproveIssueOrNormalAdj =
    hasPermission(userRole, PERMISSIONS.ISSUE_APPROVE, permissions) ||
    hasPermission(userRole, PERMISSIONS.ADJUSTMENT_APPROVE_NORMAL, permissions);
  const canApproveHighAdj = hasPermission(userRole, PERMISSIONS.ADJUSTMENT_APPROVE_HIGH, permissions);
  const canReconcile = hasPermission(userRole, PERMISSIONS.RECONCILE_RUN, permissions);

  const activeProducts = products.filter((p) => p.status === "ACTIVE");

  const [issues, setIssues] = useState<IssueRow[]>(initialIssues);
  const [returnsList, setReturnsList] = useState<ReturnRow[]>(initialReturns);
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>(initialAdjustments);
  const [movements, setMovements] = useState<LedgerRow[]>(initialMovements);
  const [reconcileResult, setReconcileResult] = useState<ReconciliationSummary | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [rejectTargetIssue, setRejectTargetIssue] = useState<IssueRow | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState("");
  const [rejectReasonError, setRejectReasonError] = useState<string | null>(null);
  const [rejectTargetAdj, setRejectTargetAdj] = useState<AdjustmentRow | null>(null);

  // Issue form
  const [issueWhId, setIssueWhId] = useState(warehouses[0]?.id ?? "");
  const [issueDept, setIssueDept] = useState("");
  const [issueRecipient, setIssueRecipient] = useState("");
  const [issueProductId, setIssueProductId] = useState(activeProducts[0]?.id ?? "");
  const [issueQty, setIssueQty] = useState("1");
  const [issueNotes, setIssueNotes] = useState("");
  const [issueKey, setIssueKey] = useState(() => makeIdempotencyKey("iss"));
  const [submittingIssue, setSubmittingIssue] = useState(false);

  // Return form
  const completedReturnableIssues = issues.filter(
    (i) =>
      i.status === "COMPLETED" &&
      i.items.some((it) => it.issuedQty - it.returnedQty > 0),
  );
  const [selectedIssueId, setSelectedIssueId] = useState(
    completedReturnableIssues[0]?.id ?? "",
  );
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [returnKey, setReturnKey] = useState(() => makeIdempotencyKey("ret"));
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Adjustment form
  const [adjWhId, setAdjWhId] = useState(warehouses[0]?.id ?? "");
  const [adjProductId, setAdjProductId] = useState(products[0]?.id ?? "");
  const [adjType, setAdjType] = useState<AdjustmentType>("DAMAGED");
  const [adjQty, setAdjQty] = useState("1");
  const [adjReason, setAdjReason] = useState("");
  const [adjKey, setAdjKey] = useState(() => makeIdempotencyKey("adj"));
  const [submittingAdj, setSubmittingAdj] = useState(false);

  // Ledger filter
  const [ledgerType, setLedgerType] = useState("ALL");

  const reloadAll = useCallback(async () => {
    const [issRes, retRes, adjRes, movRes] = await Promise.all([
      fetch("/api/inventory/issues"),
      fetch("/api/inventory/returns"),
      fetch("/api/inventory/adjustments"),
      fetch(`/api/inventory/movements?type=${ledgerType}`),
    ]);
    if (issRes.ok) setIssues((await issRes.json()).issues);
    if (retRes.ok) setReturnsList((await retRes.json()).returns);
    if (adjRes.ok) setAdjustments((await adjRes.json()).adjustments);
    if (movRes.ok) setMovements((await movRes.json()).movements);
  }, [ledgerType]);

  const selectedIssueProduct = activeProducts.find((p) => p.id === issueProductId);
  const issueProductStockInWh =
    selectedIssueProduct?.stockBalances.find((b) => b.warehouseId === issueWhId)
      ?.quantityOnHand ?? 0;
  const issueEstimatedVal =
    Number(issueQty || 0) * (selectedIssueProduct?.weightedAvgCost ?? 0);
  const issueWillNeedApproval =
    Number(issueQty || 0) > thresholds.issueQtyThreshold ||
    issueEstimatedVal > thresholds.issueValueThreshold;

  const selectedAdjProduct = products.find((p) => p.id === adjProductId);
  const adjEstimatedVal = Number(adjQty || 0) * (selectedAdjProduct?.weightedAvgCost ?? 0);
  const adjNeedsAdmin =
    Number(adjQty || 0) > thresholds.adjustmentQtyThreshold ||
    adjEstimatedVal > thresholds.adjustmentValueThreshold;

  async function handleSubmitIssue(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingIssue(true);
    try {
      const res = await fetch("/api/inventory/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: issueWhId,
          recipientDepartment: issueDept,
          recipientName: issueRecipient,
          idempotencyKey: issueKey,
          notes: issueNotes,
          items: [{ productId: issueProductId, issuedQty: Number(issueQty) }],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Issue rejected", message: data.error });
        return;
      }
      pushToast({
        type: data.issue.status === "PENDING_APPROVAL" ? "info" : "success",
        title:
          data.issue.status === "PENDING_APPROVAL"
            ? "Large issue queued for approval"
            : "Material issued",
        message: `${data.issue.issueNumber} (${data.issue.status})`,
      });
      setIssueDept("");
      setIssueRecipient("");
      setIssueNotes("");
      setIssueKey(makeIdempotencyKey("iss"));
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to submit issue." });
    } finally {
      setSubmittingIssue(false);
    }
  }

  useEffect(() => {
    if (!rejectTargetIssue) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyActionId) {
        setRejectTargetIssue(null);
        setRejectReasonError(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rejectTargetIssue, busyActionId]);

  async function handleResolveIssue(
    id: string,
    decision: "APPROVE" | "REJECT",
    rejectionReason?: string,
  ): Promise<boolean> {
    setBusyActionId(id);
    try {
      const res = await fetch(`/api/inventory/issues/${id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update issue.";
        if (decision === "REJECT") {
          setRejectReasonError(msg);
        }
        pushToast({ type: "error", title: "Action rejected", message: msg });
        return false;
      }
      pushToast({
        type: "success",
        title: `Issue ${decision === "APPROVE" ? "approved" : "rejected"}`,
        message: data.issue.issueNumber,
      });
      await reloadAll();
      return true;
    } catch {
      const msg = "Network error while updating material issue.";
      if (decision === "REJECT") {
        setRejectReasonError(msg);
      }
      pushToast({ type: "error", title: "Network error", message: msg });
      return false;
    } finally {
      setBusyActionId(null);
    }
  }

  function openRejectIssueDialog(issue: IssueRow) {
    setRejectTargetIssue(issue);
    setRejectReasonText("");
    setRejectReasonError(null);
  }

  async function handleConfirmRejectIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTargetIssue) return;

    const trimmed = rejectReasonText.trim();
    if (trimmed.length < 5) {
      setRejectReasonError("Enter a meaningful rejection reason (at least 5 characters).");
      return;
    }

    setRejectReasonError(null);
    const ok = await handleResolveIssue(rejectTargetIssue.id, "REJECT", trimmed);
    if (ok) {
      setRejectTargetIssue(null);
      setRejectReasonText("");
    }
  }

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    const issue = issues.find((i) => i.id === selectedIssueId);
    if (!issue) return;

    const items = issue.items
      .map((it) => ({
        issueItemId: it.id,
        returnQty: Number(returnQtyMap[it.id] ?? 0),
      }))
      .filter((it) => it.returnQty > 0);

    if (items.length === 0) {
      pushToast({
        type: "error",
        title: "No return quantities",
        message: "Enter a quantity greater than 0 for at least one issued item.",
      });
      return;
    }

    setSubmittingReturn(true);
    try {
      const res = await fetch("/api/inventory/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueId: issue.id,
          idempotencyKey: returnKey,
          reason: returnReason,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Return rejected", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Material returned to stock",
        message: data.materialReturn.returnNumber,
      });
      setReturnQtyMap({});
      setReturnReason("");
      setReturnKey(makeIdempotencyKey("ret"));
      await reloadAll();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to submit return." });
    } finally {
      setSubmittingReturn(false);
    }
  }

  async function handleSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingAdj(true);
    try {
      const res = await fetch("/api/inventory/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: adjWhId,
          productId: adjProductId,
          type: adjType,
          quantity: Number(adjQty),
          idempotencyKey: adjKey,
          reason: adjReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Adjustment rejected", message: data.error });
        return;
      }
      pushToast({
        type: "info",
        title: "Adjustment request submitted",
        message: `${data.adjustment.adjNumber} awaiting approval`,
      });
      setAdjReason("");
      setAdjKey(makeIdempotencyKey("adj"));
      await reloadAll();
    } catch {
      pushToast({
        type: "error",
        title: "Network error",
        message: "Failed to submit adjustment.",
      });
    } finally {
      setSubmittingAdj(false);
    }
  }

  async function handleResolveAdjustment(
    id: string,
    decision: "APPROVE" | "REJECT",
    rejectionReason?: string,
  ): Promise<string | null> {
    setBusyActionId(id);
    try {
      const res = await fetch(`/api/inventory/adjustments/${id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "REJECT" ? { decision, rejectionReason } : { decision },
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          data.details?.rejectionReason?.[0] ?? data.error ?? "Failed to update adjustment.";
        pushToast({ type: "error", title: "Action rejected", message: msg });
        return msg;
      }
      pushToast({
        type: "success",
        title: `Adjustment ${decision === "APPROVE" ? "approved" : "rejected"}`,
        message: data.adjustment.adjNumber,
      });
      await reloadAll();
      return null;
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleRunReconciliation() {
    setReconciling(true);
    try {
      const res = await fetch("/api/inventory/reconcile", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Reconciliation denied", message: data.error });
        return;
      }
      setReconcileResult(data.summary);
      pushToast({
        type: data.summary.isReconciled ? "success" : "error",
        title: data.summary.isReconciled
          ? "Ledger & Balances Reconciled (0 Variance)"
          : "Reconciliation Discrepancy Detected",
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Reconciliation failed." });
    } finally {
      setReconciling(false);
    }
  }

  const tabs = [
    { id: "issues" as const, label: "Material Issues", icon: PackageMinus },
    { id: "returns" as const, label: "Material Returns", icon: RotateCcw },
    { id: "adjustments" as const, label: "Adjustments & Write-Offs", icon: SlidersHorizontal },
    { id: "ledger" as const, label: "Movement Ledger", icon: History },
    { id: "reconcile" as const, label: "Reconciliation", icon: ClipboardCheck },
  ];

  const selectedReturnIssue = issues.find((i) => i.id === selectedIssueId);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
          Inventory Operations, Ledger &amp; Reconciliation
        </h1>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
          Row-locked atomic stock transactions with idempotency protection, threshold approvals,
          and universal no-self-approval.
        </p>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-100 pt-3 dark:border-[#292929]">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#111111] dark:text-[#A3A3A3] dark:hover:bg-[#242424]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: MATERIAL ISSUES */}
      {tab === "issues" &&
        (canIssueOrReturn ? (
          <ResponsiveResizableSplit
            storageKey="stockflow-layout-inv-issues"
            defaultLeftPercent={34}
            minLeftPercent={26}
            maxLeftPercent={48}
            minRightPercent={45}
            leftId="issue-form"
            rightId="issue-table"
            left={
              <form
                onSubmit={handleSubmitIssue}
                className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
              >
              <h2 className="text-sm font-semibold">Issue Stock Out</h2>
              <div>
                <label className="block text-xs font-medium">Warehouse *</label>
                <select
                  value={issueWhId}
                  onChange={(e) => setIssueWhId(e.target.value)}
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
                  value={issueProductId}
                  onChange={(e) => setIssueProductId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Available in warehouse: <strong className="font-mono">{issueProductStockInWh}</strong>{" "}
                  {selectedIssueProduct?.unit}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium">Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={issueQty}
                    onChange={(e) => setIssueQty(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Department *</label>
                  <input
                    type="text"
                    required
                    value={issueDept}
                    onChange={(e) => setIssueDept(e.target.value)}
                    placeholder="Production / Lab"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Recipient Name</label>
                <input
                  type="text"
                  value={issueRecipient}
                  onChange={(e) => setIssueRecipient(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <div
                className={`rounded-md border p-2.5 text-[11px] ${
                  issueWillNeedApproval
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]"
                }`}
              >
                Estimated value: <strong>{currencySymbol}{issueEstimatedVal.toFixed(2)}</strong>.{" "}
                {issueWillNeedApproval
                  ? `Exceeds threshold (${thresholds.issueQtyThreshold} units / ${currencySymbol}${thresholds.issueValueThreshold}) — stays PENDING_APPROVAL until IM or Admin approves.`
                  : "Within threshold — posts immediately on submit."}
              </div>

              <LoadingButton
                type="submit"
                loading={submittingIssue}
                loadingText="Posting Issue..."
                className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Submit Material Issue
              </LoadingButton>
            </form>
            }
            right={
              <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Recent Material Issues
                </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2">Issue #</th>
                    <th className="px-3 py-2">Warehouse / Dept</th>
                    <th className="px-3 py-2">Items &amp; Value</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Approval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {issues.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                        No material issues recorded yet.
                      </td>
                    </tr>
                  ) : (
                    issues.map((iss) => {
                      const canResolveThis =
                        canApproveIssueOrNormalAdj &&
                        iss.status === "PENDING_APPROVAL" &&
                        iss.issuedBy.id !== currentUserId;
                      return (
                        <tr key={iss.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{iss.issueNumber}</div>
                            <div className="text-[11px] text-zinc-500">By {iss.issuedBy.name}</div>
                            <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                              <FormattedDateTime value={iss.issuedAt} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono">{iss.warehouse.code}</div>
                            <div className="text-[11px] text-zinc-500">{iss.recipientDepartment}</div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            {iss.items.map((it) => (
                              <div key={it.id} className="font-mono text-[11px]">
                                {it.product.sku}: {it.issuedQty} (ret {it.returnedQty})
                              </div>
                            ))}
                            <div className="mt-0.5 text-[11px] text-zinc-500">
                              {currencySymbol}
                              {iss.totalEstimatedValue.toLocaleString("en-IN")}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                iss.status === "COMPLETED"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : iss.status === "PENDING_APPROVAL"
                                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              }`}
                            >
                              {iss.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            {iss.status === "PENDING_APPROVAL" ? (
                              canResolveThis ? (
                                <div className="inline-flex gap-1.5">
                                  <LoadingButton
                                    type="button"
                                    loading={busyActionId === iss.id}
                                    loadingText="..."
                                    onClick={() => void handleResolveIssue(iss.id, "APPROVE")}
                                    className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                  >
                                    Approve
                                  </LoadingButton>
                                  <LoadingButton
                                    type="button"
                                    loading={busyActionId === iss.id}
                                    loadingText="..."
                                    onClick={() => openRejectIssueDialog(iss)}
                                    className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                  >
                                    Reject
                                  </LoadingButton>
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400">
                                  {iss.issuedBy.id === currentUserId
                                    ? "Self-approval blocked"
                                    : "Awaiting IM/Admin"}
                                </span>
                              )
                            ) : (
                              <div className="space-y-0.5 text-[11px] text-zinc-500">
                                <div>
                                  {iss.approvedBy ? `By ${iss.approvedBy.name}` : "Auto-posted"}
                                </div>
                                {iss.status === "REJECTED" && iss.rejectionReason && (
                                  <div
                                    className="max-w-[220px] break-words text-rose-600 dark:text-rose-400"
                                    title={iss.rejectionReason}
                                  >
                                    Reason: {iss.rejectionReason}
                                  </div>
                                )}
                              </div>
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
            }
          />
        ) : (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Recent Material Issues ({issues.length})
            </h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              View-only mode. Contact a Storekeeper, Inventory Manager, or Admin to post issues.
            </p>
          </div>
        ))}

      {/* TAB 2: MATERIAL RETURNS */}
      {tab === "returns" &&
        (canIssueOrReturn ? (
          <ResponsiveResizableSplit
            storageKey="stockflow-layout-inv-returns"
            defaultLeftPercent={40}
            minLeftPercent={28}
            maxLeftPercent={54}
            minRightPercent={42}
            leftId="return-form"
            rightId="return-table"
            left={
              <form
                onSubmit={handleSubmitReturn}
                className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
              >
              <h2 className="text-sm font-semibold">Return Materials Against Completed Issue</h2>
              <div>
                <label className="block text-xs font-medium">Completed Material Issue *</label>
                <select
                  value={selectedIssueId}
                  onChange={(e) => {
                    setSelectedIssueId(e.target.value);
                    setReturnQtyMap({});
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  <option value="">Select a completed issue...</option>
                  {completedReturnableIssues.map((iss) => (
                    <option key={iss.id} value={iss.id}>
                      {iss.issueNumber} ({iss.warehouse.code} • {iss.recipientDepartment})
                    </option>
                  ))}
                </select>
              </div>

              {selectedReturnIssue && (
                <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-[#292929]">
                  {selectedReturnIssue.items.map((it) => {
                    const remaining = it.issuedQty - it.returnedQty;
                    return (
                      <div key={it.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {it.product.sku} — {it.product.name}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500">
                            Returnable: {remaining} / {it.issuedQty} {it.product.unit}
                          </div>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max={remaining}
                          value={returnQtyMap[it.id] ?? ""}
                          onChange={(e) =>
                            setReturnQtyMap((m) => ({ ...m, [it.id]: e.target.value }))
                          }
                          placeholder="0"
                          className="w-20 rounded border border-zinc-300 px-2 py-1 text-right font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium">Return Reason *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Surplus unused stock from job order"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <LoadingButton
                type="submit"
                loading={submittingReturn}
                disabled={!selectedIssueId}
                loadingText="Recording Return..."
                className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Post Material Return
              </LoadingButton>
            </form>
            }
            right={
              <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Recent Material Returns
                </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2">Return #</th>
                    <th className="px-3 py-2">Ref Issue</th>
                    <th className="px-3 py-2">Items</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {returnsList.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                        No material returns recorded yet.
                      </td>
                    </tr>
                  ) : (
                    returnsList.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2.5 align-top">
                          <div className="font-mono font-semibold">{r.returnNumber}</div>
                          <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                            <FormattedDateTime value={r.returnedAt} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          {r.issue.issueNumber} ({r.warehouse.code})
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          {r.items.map((it) => `${it.product.sku}: +${it.returnQty}`).join(", ")}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--muted-foreground)]">{r.reason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
            }
          />
        ) : (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Recent Material Returns ({returnsList.length})
            </h2>
          </div>
        ))}

      {/* TAB 3: STOCK ADJUSTMENTS */}
      {tab === "adjustments" &&
        (canIssueOrReturn ? (
          <ResponsiveResizableSplit
            storageKey="stockflow-layout-inv-adjustments"
            defaultLeftPercent={34}
            minLeftPercent={26}
            maxLeftPercent={48}
            minRightPercent={45}
            leftId="adj-form"
            rightId="adj-table"
            left={
              <form
                onSubmit={handleSubmitAdjustment}
                className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
              >
              <h2 className="text-sm font-semibold">Submit Adjustment / Damage / Loss</h2>
              <div>
                <label className="block text-xs font-medium">Warehouse *</label>
                <select
                  value={adjWhId}
                  onChange={(e) => setAdjWhId(e.target.value)}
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
                <label className="block text-xs font-medium">Product *</label>
                <select
                  value={adjProductId}
                  onChange={(e) => setAdjProductId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium">Type *</label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as AdjustmentType)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  >
                    <option value="DAMAGED">DAMAGED (-)</option>
                    <option value="LOST">LOST (-)</option>
                    <option value="ADJUSTMENT_OUT">ADJUSTMENT_OUT (-)</option>
                    <option value="ADJUSTMENT_IN">ADJUSTMENT_IN (+)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={adjQty}
                    onChange={(e) => setAdjQty(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Reason *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Cycle count variance / broken unit"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>

              <div
                className={`rounded-md border p-2.5 text-[11px] ${
                  adjNeedsAdmin
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                    : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]"
                }`}
              >
                Estimated value: <strong>{currencySymbol}{adjEstimatedVal.toFixed(2)}</strong>.{" "}
                {adjNeedsAdmin
                  ? "Exceeds threshold — ADMIN approval mandatory."
                  : "Normal threshold — Inventory Manager or Admin approval."}
              </div>

              <LoadingButton
                type="submit"
                loading={submittingAdj}
                loadingText="Submitting..."
                className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Submit Adjustment Request
              </LoadingButton>
            </form>
            }
            right={
              <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Adjustment Approval Queue
                </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2">Adj #</th>
                    <th className="px-3 py-2">Product / WH</th>
                    <th className="px-3 py-2">Type / Qty</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {adjustments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                        No adjustment requests recorded yet.
                      </td>
                    </tr>
                  ) : (
                    adjustments.map((adj) => {
                      const roleAllowed = adj.requiresAdminApproval
                        ? canApproveHighAdj
                        : canApproveIssueOrNormalAdj;
                      const canResolve =
                        adj.status === "PENDING" &&
                        roleAllowed &&
                        adj.requestedBy.id !== currentUserId;
                      return (
                        <tr key={adj.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{adj.adjNumber}</div>
                            <div className="text-[11px] text-zinc-500">
                              By {adj.requestedBy.name}
                            </div>
                            <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#737373]">
                              <FormattedDateTime value={adj.createdAt} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono">{adj.product.sku}</div>
                            <div className="text-[11px] text-zinc-500">
                              {adj.warehouse.code} • {adj.reason}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono">
                            <div>
                              {adj.type}: {adj.quantity}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {currencySymbol}
                              {adj.estimatedValue.toLocaleString("en-IN")}
                              {adj.requiresAdminApproval && " • ADMIN ONLY"}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                adj.status === "APPROVED"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : adj.status === "PENDING"
                                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              }`}
                            >
                              {adj.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            {adj.status === "PENDING" ? (
                              canResolve ? (
                                <div className="inline-flex gap-1.5">
                                  <LoadingButton
                                    type="button"
                                    loading={busyActionId === adj.id}
                                    loadingText="..."
                                    onClick={() => void handleResolveAdjustment(adj.id, "APPROVE")}
                                    className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                                  >
                                    Approve
                                  </LoadingButton>
                                  <LoadingButton
                                    type="button"
                                    loading={busyActionId === adj.id}
                                    loadingText="..."
                                    onClick={() => setRejectTargetAdj(adj)}
                                    className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                  >
                                    Reject
                                  </LoadingButton>
                                </div>
                              ) : (
                                <span className="text-[11px] text-zinc-400">
                                  {adj.requestedBy.id === currentUserId
                                    ? "Self-approval blocked"
                                    : adj.requiresAdminApproval
                                      ? "Requires ADMIN"
                                      : "Requires IM/Admin"}
                                </span>
                              )
                            ) : (
                              <span className="text-[11px] text-[var(--muted-foreground)]">
                                {adj.approvedBy ? `By ${adj.approvedBy.name}` : "Resolved"}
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
            }
          />
        ) : (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Adjustment Approval Queue ({adjustments.length})
            </h2>
          </div>
        ))}

      {/* TAB 4: MOVEMENT LEDGER */}
      {tab === "ledger" && (
        <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Immutable Stock Movement Ledger</h2>
            <select
              value={ledgerType}
              onChange={async (e) => {
                const nextType = e.target.value;
                setLedgerType(nextType);
                const res = await fetch(`/api/inventory/movements?type=${nextType}`);
                if (res.ok) setMovements((await res.json()).movements);
              }}
              className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="ALL">All Movement Types</option>
              <option value="OPENING_STOCK">OPENING_STOCK</option>
              <option value="GRN_IN">GRN_IN</option>
              <option value="ISSUE_OUT">ISSUE_OUT</option>
              <option value="RETURN_IN">RETURN_IN</option>
              <option value="ADJUSTMENT_IN">ADJUSTMENT_IN</option>
              <option value="ADJUSTMENT_OUT">ADJUSTMENT_OUT</option>
              <option value="DAMAGED_OUT">DAMAGED_OUT</option>
              <option value="LOST_OUT">LOST_OUT</option>
              <option value="TRANSFER_OUT">TRANSFER_OUT</option>
              <option value="TRANSFER_IN">TRANSFER_IN</option>
              <option value="TRANSIT_LOSS">TRANSIT_LOSS</option>
            </select>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2">Movement #</th>
                  <th className="px-3 py-2">Product / WH</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Delta</th>
                  <th className="px-3 py-2">Prev → Resulting</th>
                  <th className="px-3 py-2">Reference &amp; Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{m.movementNumber}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-semibold">{m.product.sku}</span>{" "}
                      <span className="text-zinc-500">({m.warehouse.code})</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{m.type}</td>
                    <td
                      className={`px-3 py-2.5 font-mono font-semibold ${
                        m.quantityDelta > 0
                          ? "text-emerald-600"
                          : m.quantityDelta < 0
                            ? "text-rose-600"
                            : "text-amber-600"
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      {m.auditQty ? ` (audit ${m.auditQty})` : ""}
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      {m.previousStock} → {m.resultingStock}
                    </td>
                    <td className="px-3 py-2.5 text-zinc-600 dark:text-[#A3A3A3]">
                      <span className="font-mono text-[11px]">{m.referenceCode}</span> •{" "}
                      {m.performedBy.name}
                      {m.approvedBy ? ` (Approved: ${m.approvedBy.name})` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: STOCK RECONCILIATION */}
      {tab === "reconcile" && (
        <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold">
                Ledger vs. StockBalance Reconciliation Verification
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Verifies SUM(StockMovement.quantityDelta) == StockBalance.quantityOnHand across
                every product and warehouse pair.
              </p>
            </div>
            {canReconcile ? (
              <LoadingButton
                type="button"
                loading={reconciling}
                loadingText="Verifying Ledger..."
                onClick={handleRunReconciliation}
                className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span>Run Reconciliation Now</span>
              </LoadingButton>
            ) : (
              <span className="text-xs text-zinc-500">
                Inventory Manager or Admin permission required to trigger reconciliation.
              </span>
            )}
          </div>

          {reconcileResult && (
            <div className="space-y-4 pt-2">
              <div
                className={`flex items-center gap-2.5 rounded-lg border p-4 text-xs ${
                  reconcileResult.isReconciled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                    : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                }`}
              >
                {reconcileResult.isReconciled ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                ) : (
                  <ShieldAlert className="h-5 w-5 shrink-0" />
                )}
                <div>
                  <strong>
                    {reconcileResult.isReconciled
                      ? "100% Reconciled — Zero Discrepancies"
                      : `${reconcileResult.discrepancyCount} Discrepancy Pair(s) Found`}
                  </strong>
                  <p className="mt-0.5">
                    Matched {reconcileResult.matchedPairs} / {reconcileResult.totalBalancePairs}{" "}
                    pairs | On-Hand: {reconcileResult.totalOnHandUnits} units | Ledger Sum:{" "}
                    {reconcileResult.totalLedgerSumUnits} units | In-Transit:{" "}
                    {reconcileResult.totalInTransitUnits} units | Transit Loss:{" "}
                    {reconcileResult.totalTransitLossUnits} units
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                {Object.entries(reconcileResult.movementTypeBreakdown).map(([type, stats]) => (
                  <div
                    key={type}
                    className="rounded-lg border border-zinc-200 p-3 text-xs dark:border-[#292929]"
                  >
                    <div className="font-mono text-[11px] font-semibold">{type}</div>
                    <div className="mt-1 font-mono text-zinc-600 dark:text-[#A3A3A3]">
                      {stats.count} tx | net {stats.netDelta >= 0 ? `+${stats.netDelta}` : stats.netDelta}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {rejectTargetIssue && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-issue-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmRejectIssue}
            className="w-full max-w-md space-y-4 rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="reject-issue-dialog-title"
                  className="text-sm font-semibold text-zinc-900 dark:text-[#F5F5F5]"
                >
                  Confirm Material Issue Rejection
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
                  Rejecting <span className="font-mono font-semibold">{rejectTargetIssue.issueNumber}</span>{" "}
                  for {rejectTargetIssue.recipientDepartment} ({rejectTargetIssue.totalQty} units). No stock will
                  be deducted.
                </p>
              </div>
              <button
                type="button"
                disabled={busyActionId === rejectTargetIssue.id}
                onClick={() => {
                  setRejectTargetIssue(null);
                  setRejectReasonError(null);
                }}
                aria-label="Close rejection confirmation dialog"
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-[#242424]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="issue-rejection-reason"
                className="block text-xs font-medium text-zinc-700 dark:text-[#A3A3A3]"
              >
                Rejection Reason *
              </label>
              <textarea
                id="issue-rejection-reason"
                rows={3}
                required
                minLength={5}
                maxLength={300}
                autoFocus
                value={rejectReasonText}
                onChange={(e) => {
                  setRejectReasonText(e.target.value);
                  if (rejectReasonError && e.target.value.trim().length >= 5) {
                    setRejectReasonError(null);
                  }
                }}
                placeholder="Explain why this material issue request cannot be approved (min. 5 characters)..."
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-2 text-xs focus:border-rose-500 focus:outline-none dark:border-[#292929] dark:bg-[#111111]"
              />
              {rejectReasonError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  {rejectReasonError}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyActionId === rejectTargetIssue.id}
                onClick={() => {
                  setRejectTargetIssue(null);
                  setRejectReasonError(null);
                }}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-[#292929] dark:text-[#F5F5F5] dark:hover:bg-[#242424]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={busyActionId === rejectTargetIssue.id}
                loadingText="Rejecting..."
                className="rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
              >
                Confirm Rejection
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      <RejectReasonDialog
        open={rejectTargetAdj !== null}
        title={`Reject Adjustment ${rejectTargetAdj?.adjNumber ?? ""}`}
        subtitle={
          rejectTargetAdj
            ? `${rejectTargetAdj.product.sku} (${rejectTargetAdj.type} ${rejectTargetAdj.quantity}) in ${rejectTargetAdj.warehouse.code}`
            : undefined
        }
        confirmLabel="Confirm Rejection"
        loading={rejectTargetAdj !== null && busyActionId === rejectTargetAdj.id}
        onClose={() => setRejectTargetAdj(null)}
        onConfirm={async (reason) => {
          if (!rejectTargetAdj) return null;
          const err = await handleResolveAdjustment(rejectTargetAdj.id, "REJECT", reason);
          if (!err) setRejectTargetAdj(null);
          return err;
        }}
      />
    </div>
  );
}
