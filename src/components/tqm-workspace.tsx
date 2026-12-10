"use client";

import type {
  DefectSeverity,
  DefectStatus,
  PdcaStage,
  Role,
  RootCauseCategory,
} from "@prisma/client";
import {
  Activity,
  Award,
  CheckCircle2,
  ClipboardCheck,
  GitBranch,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppUi } from "@/components/providers";
import {
  EmptyState,
  InlineErrorState,
  LoadingButton,
} from "@/components/ui/loading";
import type { getTqmOverview } from "@/server/tqm";

type TqmOverviewData = Awaited<ReturnType<typeof getTqmOverview>>;

export function TqmWorkspace({
  userRole,
  canWrite,
  initialData,
}: {
  userRole: Role;
  canWrite: boolean;
  initialData: TqmOverviewData;
}) {
  const { pushToast } = useAppUi();
  const [data, setData] = useState<TqmOverviewData>(initialData);
  const [activeTab, setActiveTab] = useState<"hoq" | "fmea" | "defects" | "pdca">("hoq");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Interactive FMEA editing state
  const [editingFmea, setEditingFmea] = useState<TqmOverviewData["fmeaItems"][number] | null>(
    null,
  );
  const [fmeaForm, setFmeaForm] = useState({
    severity: 5,
    occurrence: 4,
    detection: 4,
    pokaYokeControl: "",
    mitigationAction: "",
    ownerRole: "INVENTORY_MANAGER" as Role,
  });
  const [savingFmea, setSavingFmea] = useState(false);

  // Defect Checksheet form state
  const [defectForm, setDefectForm] = useState({
    module: "GRN_RECEIVING",
    title: "",
    description: "",
    rootCauseCategory: "PROCESS" as RootCauseCategory,
    severity: "MEDIUM" as DefectSeverity,
    fmeaItemId: "",
  });
  const [creatingDefect, setCreatingDefect] = useState(false);
  const [updatingDefectId, setUpdatingDefectId] = useState<string | null>(null);

  // PDCA form state
  const [pdcaForm, setPdcaForm] = useState({
    cycleName: "",
    planText: "",
    doText: "",
    checkText: "",
    actText: "",
    baselineMetric: "",
    targetMetric: "",
    measuredMetric: "Pending measurement",
    defectLogId: "",
  });
  const [creatingPdca, setCreatingPdca] = useState(false);
  const [updatingPdcaId, setUpdatingPdcaId] = useState<string | null>(null);

  async function refreshTqm() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const res = await fetch("/api/tqm");
      const json = await res.json();
      if (!res.ok) {
        setRefreshError(json.error ?? "Failed to reload TQM metrics.");
        return;
      }
      setData(json as TqmOverviewData);
    } catch {
      setRefreshError("Network error while refreshing TQM workspace.");
    } finally {
      setRefreshing(false);
    }
  }

  function openFmeaEditor(item: TqmOverviewData["fmeaItems"][number]) {
    setEditingFmea(item);
    setFmeaForm({
      severity: item.severity,
      occurrence: item.occurrence,
      detection: item.detection,
      pokaYokeControl: item.pokaYokeControl,
      mitigationAction: item.mitigationAction,
      ownerRole: item.ownerRole as Role,
    });
  }

  async function handleSaveFmea(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFmea) return;
    setSavingFmea(true);
    try {
      const res = await fetch(`/api/tqm/fmea/${editingFmea.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fmeaForm),
      });
      const json = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "FMEA update failed", message: json.error });
        return;
      }
      pushToast({
        type: "success",
        title: "FMEA updated",
        message: `New RPN = ${json.fmeaItem.rpn}`,
      });
      setEditingFmea(null);
      await refreshTqm();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not save FMEA." });
    } finally {
      setSavingFmea(false);
    }
  }

  async function handleCreateDefect(e: React.FormEvent) {
    e.preventDefault();
    setCreatingDefect(true);
    try {
      const res = await fetch("/api/tqm/defects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(defectForm),
      });
      const json = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Defect rejected", message: json.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Defect recorded",
        message: `${json.defect.defectCode} logged to live checksheet.`,
      });
      setDefectForm({
        module: "GRN_RECEIVING",
        title: "",
        description: "",
        rootCauseCategory: "PROCESS",
        severity: "MEDIUM",
        fmeaItemId: "",
      });
      await refreshTqm();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to log defect." });
    } finally {
      setCreatingDefect(false);
    }
  }

  async function handleDefectStatus(defectId: string, status: DefectStatus) {
    setUpdatingDefectId(defectId);
    try {
      const res = await fetch(`/api/tqm/defects/${defectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const json = await res.json();
        pushToast({ type: "error", title: "Update failed", message: json.error });
        return;
      }
      pushToast({ type: "success", title: `Defect marked ${status}` });
      await refreshTqm();
    } finally {
      setUpdatingDefectId(null);
    }
  }

  async function handleCreatePdca(e: React.FormEvent) {
    e.preventDefault();
    setCreatingPdca(true);
    try {
      const res = await fetch("/api/tqm/pdca", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pdcaForm),
      });
      const json = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "PDCA rejected", message: json.error });
        return;
      }
      pushToast({
        type: "success",
        title: "PDCA cycle created",
        message: json.pdca.cycleName,
      });
      setPdcaForm({
        cycleName: "",
        planText: "",
        doText: "",
        checkText: "",
        actText: "",
        baselineMetric: "",
        targetMetric: "",
        measuredMetric: "Pending measurement",
        defectLogId: "",
      });
      await refreshTqm();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create PDCA." });
    } finally {
      setCreatingPdca(false);
    }
  }

  async function handlePdcaStage(pdcaId: string, status: PdcaStage) {
    setUpdatingPdcaId(pdcaId);
    try {
      const res = await fetch(`/api/tqm/pdca/${pdcaId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const json = await res.json();
        pushToast({ type: "error", title: "Update failed", message: json.error });
        return;
      }
      pushToast({ type: "success", title: `PDCA stage: ${status}` });
      await refreshTqm();
    } finally {
      setUpdatingPdcaId(null);
    }
  }

  const liveRpn = fmeaForm.severity * fmeaForm.occurrence * fmeaForm.detection;
  const k = data.liveKpis;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header + Live KPI Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-blue-600" />
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                TQM &amp; Quality Assurance Hub (BBAT104 — Q13)
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              House of Quality (HOQ), FMEA + RPN Calculator, Live Defect Checksheet, Pareto
              (80/20), 4M Fishbone, and PDCA connected strictly to real database records.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {canWrite ? `${userRole}: Full TQM Write` : `${userRole}: Read-Only TQM View`}
            </span>
            <LoadingButton
              type="button"
              loading={refreshing}
              loadingText="Refreshing..."
              onClick={() => void refreshTqm()}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh KPIs</span>
            </LoadingButton>
          </div>
        </div>

        {/* Live KPI Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">Ledger Reconciliation</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold">
              {k.discrepancyCount === 0 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-600" />
              )}
              <span>
                {k.discrepancyCount === 0
                  ? `100% (${k.reconciledPairs} pairs)`
                  : `${k.discrepancyCount} mismatch`}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">25K Search (Idx vs Seq)</div>
            <div className="mt-1 font-mono text-sm font-semibold">
              {k.avgIndexed25kMs !== null && k.avgUnindexed25kMs !== null
                ? `${k.avgIndexed25kMs}ms vs ${k.avgUnindexed25kMs}ms`
                : "Run 25K benchmarks"}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">GRN Quality Acceptance</div>
            <div className="mt-1 font-mono text-sm font-semibold">
              {k.grnAcceptancePct !== null
                ? `${k.grnAcceptancePct}% (${k.grnTotalReceived} rcvd)`
                : "No GRNs posted yet"}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">Live Defects (Open / Total)</div>
            <div className="mt-1 font-mono text-sm font-semibold">
              {k.openDefects} / {k.totalDefects} logged
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">PDCA / RBAC Blocks</div>
            <div className="mt-1 font-mono text-sm font-semibold">
              {k.completedPdca} done ({k.activePdca} active) • {k.authDeniedBlocked} blocks
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {[
            { id: "hoq", label: "House of Quality & KPIs", icon: Award },
            { id: "fmea", label: `FMEA & RPN (${data.fmeaItems.length})`, icon: ShieldAlert },
            {
              id: "defects",
              label: `Checksheet, Pareto & Fishbone (${data.defects.length})`,
              icon: ClipboardCheck,
            },
            { id: "pdca", label: `PDCA Cycles (${data.pdcaActions.length})`, icon: TrendingUp },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-blue-600 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {refreshError && (
        <InlineErrorState
          title="TQM refresh failed"
          message={refreshError}
          onRetry={() => void refreshTqm()}
        />
      )}

      {/* TAB 1: HOUSE OF QUALITY (HOQ) */}
      {activeTab === "hoq" && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold">
              House of Quality (HOQ) — VOC to CTQ Engineering Traceability
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Maps Voice of Customer requirements directly to implemented database constraints,
            Poka-Yoke controls, and measurable CTQ targets.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2.5">VOC ID</th>
                  <th className="px-3 py-2.5">Stakeholder Need (VOC)</th>
                  <th className="px-3 py-2.5">Wt (1–5)</th>
                  <th className="px-3 py-2.5">CTQ Engineering Metric</th>
                  <th className="px-3 py-2.5">Poka-Yoke Control</th>
                  <th className="px-3 py-2.5">Target Spec</th>
                  <th className="px-3 py-2.5">Module</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.houseOfQuality.map((row) => (
                  <tr key={row.vocId}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{row.vocId}</td>
                    <td className="px-3 py-2.5 font-medium">{row.stakeholderNeed}</td>
                    <td className="px-3 py-2.5 font-mono">{row.importance}/5</td>
                    <td className="px-3 py-2.5">{row.ctqMetric}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {row.pokaYokeControl}
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">{row.targetSpec}</td>
                    <td className="px-3 py-2.5">
                      <Link
                        href={row.moduleLink}
                        className="font-mono text-[11px] font-medium text-blue-600 hover:underline"
                      >
                        {row.moduleLink}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: FMEA & RPN CALCULATOR */}
      {activeTab === "fmea" && (
        <div className="space-y-4">
          {editingFmea && (
            <form
              onSubmit={handleSaveFmea}
              className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 text-xs dark:border-blue-900 dark:bg-blue-950/20"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  Interactive FMEA RPN Calculator — {editingFmea.processStep}
                </h3>
                <span className="rounded bg-blue-600 px-2.5 py-1 font-mono font-semibold text-white">
                  Calculated RPN = {fmeaForm.severity} × {fmeaForm.occurrence} ×{" "}
                  {fmeaForm.detection} = {liveRpn}
                </span>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-medium">Severity (1–10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={fmeaForm.severity}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, severity: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium">Occurrence (1–10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={fmeaForm.occurrence}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, occurrence: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium">Detection (1–10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={fmeaForm.detection}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, detection: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium">Owner Role</label>
                  <select
                    value={fmeaForm.ownerRole}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, ownerRole: e.target.value as Role }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="ADMIN">ADMIN</option>
                    <option value="INVENTORY_MANAGER">INVENTORY_MANAGER</option>
                    <option value="PURCHASE_MANAGER">PURCHASE_MANAGER</option>
                    <option value="STOREKEEPER">STOREKEEPER</option>
                  </select>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-medium">Poka-Yoke Control</label>
                  <input
                    type="text"
                    required
                    value={fmeaForm.pokaYokeControl}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, pokaYokeControl: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium">Mitigation Action</label>
                  <input
                    type="text"
                    required
                    value={fmeaForm.mitigationAction}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, mitigationAction: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="mt-3 flex gap-2">
                <LoadingButton
                  type="submit"
                  loading={savingFmea}
                  loadingText="Saving RPN..."
                  className="rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700"
                >
                  Save FMEA &amp; Recalculate RPN
                </LoadingButton>
                <button
                  type="button"
                  onClick={() => setEditingFmea(null)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium dark:border-slate-700 dark:bg-slate-900"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">
              Failure Mode &amp; Effects Analysis (RPN = Severity × Occurrence × Detection)
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Process Step</th>
                    <th className="px-3 py-2">Failure Mode &amp; Cause</th>
                    <th className="px-3 py-2">S / O / D</th>
                    <th className="px-3 py-2">RPN</th>
                    <th className="px-3 py-2">Poka-Yoke Control</th>
                    <th className="px-3 py-2">Linked Defects</th>
                    {canWrite && <th className="px-3 py-2 text-right">Edit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.fmeaItems.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5 align-top font-semibold">{item.processStep}</td>
                      <td className="px-3 py-2.5 align-top">
                        <div>{item.failureMode}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Cause: {item.potentialCause}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top font-mono">
                        {item.severity} × {item.occurrence} × {item.detection}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 font-mono font-semibold ${
                            item.rpn >= 150
                              ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : item.rpn >= 80
                                ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {item.rpn}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top text-[11px]">
                        <div>{item.pokaYokeControl}</div>
                        <div className="mt-0.5 text-slate-500">Owner: {item.ownerRole}</div>
                      </td>
                      <td className="px-3 py-2.5 align-top font-mono">{item._count.defects}</td>
                      {canWrite && (
                        <td className="px-3 py-2.5 align-top text-right">
                          <button
                            type="button"
                            onClick={() => openFmeaEditor(item)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Recalculate</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DEFECT CHECKSHEET, PARETO & FISHBONE */}
      {activeTab === "defects" && (
        <div className="space-y-5">
          {/* Pareto + Fishbone Analytics */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">
                    Pareto Analysis (80/20 Vital Few Defect Sources)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Computed dynamically from live <code className="font-mono">DefectLog</code> rows.
                  </p>
                </div>
                <Activity className="h-4 w-4 text-blue-600" />
              </div>

              {data.pareto.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="No operational defects recorded yet"
                    description="Pareto bars appear automatically when GRN damaged/rejected goods, transit losses, or manual defects are logged."
                  />
                </div>
              ) : (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.pareto}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="module" fontSize={11} />
                      <YAxis yAxisId="left" allowDecimals={false} fontSize={11} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        unit="%"
                        fontSize={11}
                      />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Bar
                        yAxisId="left"
                        dataKey="count"
                        name="Defect Count"
                        fill="#2563eb"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="cumulativePct"
                        name="Cumulative %"
                        stroke="#e11d48"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* 4M Ishikawa / Fishbone Diagram */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">
                    Ishikawa / 4M Fishbone Root-Cause Map
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Live classification across People, Process, Software Code, and Infrastructure.
                  </p>
                </div>
                <GitBranch className="h-4 w-4 text-blue-600" />
              </div>

              {data.defects.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="No root-cause branches populated yet"
                    description="Log or trigger an operational defect to map causes into the 4M Fishbone."
                  />
                </div>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {data.fishbone.map((branch) => (
                    <div
                      key={branch.category}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{branch.label}</span>
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                          {branch.count}
                        </span>
                      </div>
                      {branch.items.length === 0 ? (
                        <p className="mt-1.5 text-[11px] text-slate-400">No logged causes.</p>
                      ) : (
                        <ul className="mt-2 space-y-1">
                          {branch.items.slice(0, 4).map((it) => (
                            <li key={it.id} className="truncate text-[11px]">
                              <span className="font-mono font-semibold">{it.defectCode}</span>:{" "}
                              {it.title}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {canWrite && (
              <form
                onSubmit={handleCreateDefect}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2">
                  <Plus className="h-4 w-4 text-blue-600" />
                  <h3 className="text-sm font-semibold">Log Quality Defect (Checksheet)</h3>
                </div>

                <div>
                  <label className="block font-medium">Module</label>
                  <select
                    value={defectForm.module}
                    onChange={(e) => setDefectForm((f) => ({ ...f, module: e.target.value }))}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="GRN_RECEIVING">GRN_RECEIVING</option>
                    <option value="WAREHOUSE_TRANSFER">WAREHOUSE_TRANSFER</option>
                    <option value="INVENTORY_LEDGER">INVENTORY_LEDGER</option>
                    <option value="Q13_SEARCH">Q13_SEARCH</option>
                    <option value="PURCHASE_WORKFLOW">PURCHASE_WORKFLOW</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium">Defect Title</label>
                  <input
                    type="text"
                    required
                    value={defectForm.title}
                    onChange={(e) => setDefectForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Damaged packaging during pallet unload"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium">4M Root Cause</label>
                    <select
                      value={defectForm.rootCauseCategory}
                      onChange={(e) =>
                        setDefectForm((f) => ({
                          ...f,
                          rootCauseCategory: e.target.value as RootCauseCategory,
                        }))
                      }
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="PEOPLE">PEOPLE</option>
                      <option value="PROCESS">PROCESS</option>
                      <option value="SOFTWARE_CODE">SOFTWARE_CODE</option>
                      <option value="INFRASTRUCTURE">INFRASTRUCTURE</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium">Severity</label>
                    <select
                      value={defectForm.severity}
                      onChange={(e) =>
                        setDefectForm((f) => ({
                          ...f,
                          severity: e.target.value as DefectSeverity,
                        }))
                      }
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="CRITICAL">CRITICAL</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium">Linked FMEA Control (Optional)</label>
                  <select
                    value={defectForm.fmeaItemId}
                    onChange={(e) =>
                      setDefectForm((f) => ({ ...f, fmeaItemId: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">None</option>
                    {data.fmeaItems.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.processStep} (RPN {f.rpn})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium">Description</label>
                  <textarea
                    required
                    rows={3}
                    value={defectForm.description}
                    onChange={(e) =>
                      setDefectForm((f) => ({ ...f, description: e.target.value }))
                    }
                    placeholder="Observed symptoms, affected document ref, and corrective action needed"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <LoadingButton
                  type="submit"
                  loading={creatingDefect}
                  loadingText="Logging defect..."
                  className="w-full rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700"
                >
                  Record Defect
                </LoadingButton>
              </form>
            )}

            <div
              className={`rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
                canWrite ? "lg:col-span-8" : "lg:col-span-12"
              }`}
            >
              <h3 className="text-sm font-semibold">
                Defect Checksheet Ledger ({data.defects.length})
              </h3>
              {data.defects.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="Defect checksheet is clean"
                    description="No discrepancies or defects have been recorded yet."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Code / Module</th>
                        <th className="px-3 py-2">Title &amp; 4M Cause</th>
                        <th className="px-3 py-2">Severity</th>
                        <th className="px-3 py-2">Status</th>
                        {canWrite && <th className="px-3 py-2 text-right">Workflow</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {data.defects.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{d.defectCode}</div>
                            <div className="font-mono text-[10px] text-slate-500">{d.module}</div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-medium">{d.title}</div>
                            <div className="text-[11px] text-slate-500">
                              4M: {d.rootCauseCategory} • Reported by {d.reportedBy.name}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono">{d.severity}</td>
                          <td className="px-3 py-2.5 align-top font-mono">{d.status}</td>
                          {canWrite && (
                            <td className="px-3 py-2.5 align-top text-right">
                              {d.status !== "RESOLVED" ? (
                                <LoadingButton
                                  type="button"
                                  loading={updatingDefectId === d.id}
                                  loadingText="Saving..."
                                  onClick={() => void handleDefectStatus(d.id, "RESOLVED")}
                                  className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  Resolve
                                </LoadingButton>
                              ) : (
                                <span className="text-[11px] text-emerald-600">Resolved</span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PDCA TRACKER */}
      {activeTab === "pdca" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {canWrite && (
            <form
              onSubmit={handleCreatePdca}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <h3 className="text-sm font-semibold">Start PDCA Improvement Cycle</h3>
              <div>
                <label className="block font-medium">Cycle Name</label>
                <input
                  type="text"
                  required
                  value={pdcaForm.cycleName}
                  onChange={(e) => setPdcaForm((f) => ({ ...f, cycleName: e.target.value }))}
                  placeholder="e.g. Reduce GRN vendor packaging damage"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium">Plan</label>
                <textarea
                  required
                  rows={2}
                  value={pdcaForm.planText}
                  onChange={(e) => setPdcaForm((f) => ({ ...f, planText: e.target.value }))}
                  placeholder="Hypothesis and corrective intervention plan"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium">Baseline Metric</label>
                  <input
                    type="text"
                    required
                    value={pdcaForm.baselineMetric}
                    onChange={(e) =>
                      setPdcaForm((f) => ({ ...f, baselineMetric: e.target.value }))
                    }
                    placeholder="e.g. 5.03ms seq"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium">Target Metric</label>
                  <input
                    type="text"
                    required
                    value={pdcaForm.targetMetric}
                    onChange={(e) =>
                      setPdcaForm((f) => ({ ...f, targetMetric: e.target.value }))
                    }
                    placeholder="e.g. < 1.0ms GIN"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium">Measured Result</label>
                <input
                  type="text"
                  value={pdcaForm.measuredMetric}
                  onChange={(e) =>
                    setPdcaForm((f) => ({ ...f, measuredMetric: e.target.value }))
                  }
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <LoadingButton
                type="submit"
                loading={creatingPdca}
                loadingText="Creating PDCA..."
                className="w-full rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700"
              >
                Create PDCA Cycle
              </LoadingButton>
            </form>
          )}

          <div
            className={`rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
              canWrite ? "lg:col-span-8" : "lg:col-span-12"
            }`}
          >
            <h3 className="text-sm font-semibold">
              Continuous Improvement Log — PDCA ({data.pdcaActions.length})
            </h3>

            {data.pdcaActions.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No PDCA improvement cycles created yet"
                  description="Start a genuine PDCA cycle when tracking corrective actions and measured KPI gains."
                />
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {data.pdcaActions.map((p) => {
                  const stages: PdcaStage[] = ["PLAN", "DO", "CHECK", "ACT", "COMPLETED"];
                  const nextStage = stages[Math.min(stages.indexOf(p.status) + 1, stages.length - 1)];
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg border border-slate-200 p-4 text-xs dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {p.cycleName}
                          </span>
                          <span className="ml-2 rounded bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                            {p.status}
                          </span>
                        </div>
                        {canWrite && p.status !== "COMPLETED" && nextStage && (
                          <LoadingButton
                            type="button"
                            loading={updatingPdcaId === p.id}
                            loadingText="Advancing..."
                            onClick={() => void handlePdcaStage(p.id, nextStage)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            Advance → {nextStage}
                          </LoadingButton>
                        )}
                      </div>
                      <p className="mt-1.5 text-slate-600 dark:text-slate-300">{p.planText}</p>
                      <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] text-slate-500">
                        <span>Baseline: {p.baselineMetric}</span>
                        <span>Target: {p.targetMetric}</span>
                        <span>Measured: {p.measuredMetric}</span>
                        <span>Owner: {p.owner.name}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
