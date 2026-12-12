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
import { ResponsiveResizableSplit } from "@/components/ui/resizable";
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
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[var(--foreground)]" />
              <h1 className="text-lg font-semibold text-[var(--foreground)]">
                TQM &amp; Quality Assurance Hub (BBAT104 — Q13)
              </h1>
            </div>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              House of Quality (HOQ), FMEA + RPN Calculator, Live Defect Checksheet, Pareto
              (80/20), 4M Fishbone, and PDCA connected strictly to real database records.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
              {canWrite ? `${userRole}: Full TQM Write` : `${userRole}: Read-Only TQM View`}
            </span>
            <LoadingButton
              type="button"
              loading={refreshing}
              loadingText="Refreshing..."
              onClick={() => void refreshTqm()}
              className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh KPIs</span>
            </LoadingButton>
          </div>
        </div>

        {/* Live KPI Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Ledger Reconciliation</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--foreground)]">
              {k.discrepancyCount === 0 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-500" />
              )}
              <span>
                {k.discrepancyCount === 0
                  ? `100% (${k.reconciledPairs} pairs)`
                  : `${k.discrepancyCount} mismatch`}
              </span>
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">25K Search (Idx vs Seq)</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--foreground)]">
              {k.avgIndexed25kMs !== null && k.avgUnindexed25kMs !== null
                ? `${k.avgIndexed25kMs}ms vs ${k.avgUnindexed25kMs}ms`
                : "Run 25K benchmarks"}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">GRN Quality Acceptance</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--foreground)]">
              {k.grnAcceptancePct !== null
                ? `${k.grnAcceptancePct}% (${k.grnTotalReceived} rcvd)`
                : "No GRNs posted yet"}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">Live Defects (Open / Total)</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--foreground)]">
              {k.openDefects} / {k.totalDefects} logged
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3">
            <div className="text-[11px] text-[var(--muted-foreground)]">PDCA / RBAC Blocks</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--foreground)]">
              {k.completedPdca} done ({k.activePdca} active) • {k.authDeniedBlocked} blocks
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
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
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                    : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--accent)]"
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
        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--foreground)]" />
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              House of Quality (HOQ) — VOC to CTQ Engineering Traceability
            </h2>
          </div>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Maps Voice of Customer requirements directly to implemented database constraints,
            Poka-Yoke controls, and measurable CTQ targets.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">VOC ID</th>
                  <th className="px-3 py-2.5 font-medium">Stakeholder Need (VOC)</th>
                  <th className="px-3 py-2.5 font-medium">Wt (1–5)</th>
                  <th className="px-3 py-2.5 font-medium">CTQ Engineering Metric</th>
                  <th className="px-3 py-2.5 font-medium">Poka-Yoke Control</th>
                  <th className="px-3 py-2.5 font-medium">Target Spec</th>
                  <th className="px-3 py-2.5 font-medium">Module</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.houseOfQuality.map((row) => (
                  <tr key={row.vocId} className="hover:bg-[var(--accent)]/60">
                    <td className="px-3 py-2.5 font-mono font-semibold text-[var(--foreground)]">
                      {row.vocId}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[var(--foreground)]">
                      {row.stakeholderNeed}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[var(--foreground)]">
                      {row.importance}/5
                    </td>
                    <td className="px-3 py-2.5 text-[var(--foreground)]">{row.ctqMetric}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                      {row.pokaYokeControl}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-[var(--muted-foreground)]">
                      {row.targetSpec}
                    </td>
                    <td className="px-3 py-2.5">
                      <Link
                        href={row.moduleLink}
                        className="font-mono text-[11px] font-medium text-[var(--foreground)] underline decoration-[var(--muted-foreground)]/50 underline-offset-2 hover:decoration-[var(--foreground)]"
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

      {/* TAB 2: FMEA & RPN CALCULATOR (Resizable Analysis & Editor Split) */}
      {activeTab === "fmea" && (
        <ResponsiveResizableSplit
          storageKey="stockflow-layout-tqm-fmea"
          defaultLeftPercent={62}
          minLeftPercent={45}
          maxLeftPercent={75}
          minRightPercent={25}
          leftId="fmea-matrix"
          rightId="fmea-editor"
          left={
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                Failure Mode &amp; Effects Analysis (RPN = Severity × Occurrence × Detection)
              </h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Process Step</th>
                      <th className="px-3 py-2 font-medium">Failure Mode &amp; Cause</th>
                      <th className="px-3 py-2 font-medium">S / O / D</th>
                      <th className="px-3 py-2 font-medium">RPN</th>
                      <th className="px-3 py-2 font-medium">Poka-Yoke Control</th>
                      <th className="px-3 py-2 font-medium">Defects</th>
                      {canWrite && <th className="px-3 py-2 text-right font-medium">Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.fmeaItems.map((item) => (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          editingFmea?.id === item.id
                            ? "bg-[var(--accent)]"
                            : "hover:bg-[var(--accent)]/60"
                        }`}
                      >
                        <td className="px-3 py-2.5 align-top font-semibold text-[var(--foreground)]">
                          {item.processStep}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <div className="text-[var(--foreground)]">{item.failureMode}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                            Cause: {item.potentialCause}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top font-mono text-[var(--foreground)]">
                          {item.severity} × {item.occurrence} × {item.detection}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span
                            className={`inline-block rounded px-2 py-0.5 font-mono font-semibold ${
                              item.rpn >= 150
                                ? "border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
                                : item.rpn >= 80
                                  ? "border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                            }`}
                          >
                            {item.rpn}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-top text-[11px]">
                          <div className="text-[var(--foreground)]">{item.pokaYokeControl}</div>
                          <div className="mt-0.5 text-[var(--muted-foreground)]">
                            Owner: {item.ownerRole}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top font-mono text-[var(--foreground)]">
                          {item._count.defects}
                        </td>
                        {canWrite && (
                          <td className="px-3 py-2.5 align-top text-right">
                            <button
                              type="button"
                              onClick={() => openFmeaEditor(item)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--secondary)] px-2 py-1 text-[11px] text-[var(--foreground)] hover:bg-[var(--accent)]"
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
          }
          right={
            editingFmea ? (
              <form
                onSubmit={handleSaveFmea}
                className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">
                    Interactive RPN Editor — {editingFmea.processStep}
                  </h3>
                  <span className="rounded bg-[var(--primary)] px-2.5 py-1 font-mono font-semibold text-[var(--primary-foreground)]">
                    RPN = {fmeaForm.severity} × {fmeaForm.occurrence} × {fmeaForm.detection} ={" "}
                    {liveRpn}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Severity (1–10)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      required
                      value={fmeaForm.severity}
                      onChange={(e) =>
                        setFmeaForm((f) => ({ ...f, severity: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Occurrence (1–10)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      required
                      value={fmeaForm.occurrence}
                      onChange={(e) =>
                        setFmeaForm((f) => ({ ...f, occurrence: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Detection (1–10)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      required
                      value={fmeaForm.detection}
                      onChange={(e) =>
                        setFmeaForm((f) => ({ ...f, detection: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">Owner Role</label>
                    <select
                      value={fmeaForm.ownerRole}
                      onChange={(e) =>
                        setFmeaForm((f) => ({ ...f, ownerRole: e.target.value as Role }))
                      }
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="INVENTORY_MANAGER">INVENTORY_MANAGER</option>
                      <option value="PURCHASE_MANAGER">PURCHASE_MANAGER</option>
                      <option value="STOREKEEPER">STOREKEEPER</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-[var(--foreground)]">
                    Poka-Yoke Control
                  </label>
                  <input
                    type="text"
                    required
                    value={fmeaForm.pokaYokeControl}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, pokaYokeControl: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--foreground)]">
                    Mitigation Action
                  </label>
                  <input
                    type="text"
                    required
                    value={fmeaForm.mitigationAction}
                    onChange={(e) =>
                      setFmeaForm((f) => ({ ...f, mitigationAction: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <LoadingButton
                    type="submit"
                    loading={savingFmea}
                    loadingText="Saving RPN..."
                    className="rounded-md bg-[var(--primary)] px-3 py-1.5 font-medium text-[var(--primary-foreground)] hover:opacity-90"
                  >
                    Save FMEA &amp; Recalculate RPN
                  </LoadingButton>
                  <button
                    type="button"
                    onClick={() => setEditingFmea(null)}
                    className="rounded-md border border-[var(--border)] px-3 py-1.5 font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 text-xs">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  FMEA Scoring &amp; Controls Panel
                </h3>
                <p className="text-[var(--muted-foreground)]">
                  {canWrite
                    ? "Click Recalculate on any failure mode row to adjust Severity (1–10), Occurrence (1–10), Detection (1–10), or update Poka-Yoke safeguards."
                    : "Review S × O × D risk scores and linked operational defect counts."}
                </p>
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted-foreground)]">Critical Risk (RPN ≥ 150)</span>
                    <span className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[11px] text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
                      {data.fmeaItems.filter((i) => i.rpn >= 150).length} items
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted-foreground)]">Moderate Risk (80–149)</span>
                    <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                      {data.fmeaItems.filter((i) => i.rpn >= 80 && i.rpn < 150).length} items
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted-foreground)]">Low Risk (&lt; 80)</span>
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300">
                      {data.fmeaItems.filter((i) => i.rpn < 80).length} items
                    </span>
                  </div>
                </div>
              </div>
            )
          }
        />
      )}

      {/* TAB 3: DEFECT CHECKSHEET, PARETO & FISHBONE */}
      {activeTab === "defects" && (
        <div className="space-y-5">
          {/* Resizable Pareto + Fishbone Analytics */}
          <ResponsiveResizableSplit
            storageKey="stockflow-layout-tqm-charts"
            defaultLeftPercent={50}
            minLeftPercent={34}
            maxLeftPercent={66}
            minRightPercent={34}
            leftId="pareto-chart"
            rightId="fishbone-map"
            left={
              <div className="h-full rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--foreground)]">
                      Pareto Analysis (80/20 Vital Few Defect Sources)
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                      Computed dynamically from live <code className="font-mono">DefectLog</code> rows.
                    </p>
                  </div>
                  <Activity className="h-4 w-4 text-[var(--muted-foreground)]" />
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
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="module" fontSize={11} stroke="var(--chart-axis)" />
                        <YAxis yAxisId="left" allowDecimals={false} fontSize={11} stroke="var(--chart-axis)" />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          domain={[0, 100]}
                          unit="%"
                          fontSize={11}
                          stroke="var(--chart-axis)"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--popover)",
                            borderColor: "var(--border)",
                            color: "var(--foreground)",
                            fontSize: "12px",
                            borderRadius: "6px",
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: "11px" }} />
                        <Bar
                          yAxisId="left"
                          dataKey="count"
                          name="Defect Count"
                          fill="var(--chart-primary)"
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="cumulativePct"
                          name="Cumulative %"
                          stroke="var(--chart-danger)"
                          strokeWidth={2}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            }
            right={
              <div className="h-full rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--foreground)]">
                      Ishikawa / 4M Fishbone Root-Cause Map
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                      Live classification across People, Process, Software Code, and Infrastructure.
                    </p>
                  </div>
                  <GitBranch className="h-4 w-4 text-[var(--muted-foreground)]" />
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
                        className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-semibold text-[var(--foreground)]">
                          <span>{branch.label}</span>
                          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--foreground)]">
                            {branch.count}
                          </span>
                        </div>
                        {branch.items.length === 0 ? (
                          <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
                            No logged causes.
                          </p>
                        ) : (
                          <ul className="mt-2 space-y-1 text-[var(--foreground)]">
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
            }
          />

          {canWrite ? (
            <ResponsiveResizableSplit
              storageKey="stockflow-layout-tqm-defects"
              defaultLeftPercent={34}
              minLeftPercent={26}
              maxLeftPercent={50}
              minRightPercent={45}
              leftId="defect-form"
              rightId="defect-ledger"
              left={
                <form
                  onSubmit={handleCreateDefect}
                  className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Plus className="h-4 w-4 text-[var(--foreground)]" />
                    <h3 className="text-sm font-semibold text-[var(--foreground)]">
                      Log Quality Defect (Checksheet)
                    </h3>
                  </div>

                  <div>
                    <label className="block font-medium text-[var(--foreground)]">Module</label>
                    <select
                      value={defectForm.module}
                      onChange={(e) => setDefectForm((f) => ({ ...f, module: e.target.value }))}
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    >
                      <option value="GRN_RECEIVING">GRN_RECEIVING</option>
                      <option value="WAREHOUSE_TRANSFER">WAREHOUSE_TRANSFER</option>
                      <option value="INVENTORY_LEDGER">INVENTORY_LEDGER</option>
                      <option value="Q13_SEARCH">Q13_SEARCH</option>
                      <option value="PURCHASE_WORKFLOW">PURCHASE_WORKFLOW</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-[var(--foreground)]">Defect Title</label>
                    <input
                      type="text"
                      required
                      value={defectForm.title}
                      onChange={(e) => setDefectForm((f) => ({ ...f, title: e.target.value }))}
                      placeholder="e.g. Damaged packaging during pallet unload"
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-medium text-[var(--foreground)]">4M Root Cause</label>
                      <select
                        value={defectForm.rootCauseCategory}
                        onChange={(e) =>
                          setDefectForm((f) => ({
                            ...f,
                            rootCauseCategory: e.target.value as RootCauseCategory,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2 py-1.5 text-[var(--foreground)]"
                      >
                        <option value="PEOPLE">PEOPLE</option>
                        <option value="PROCESS">PROCESS</option>
                        <option value="SOFTWARE_CODE">SOFTWARE_CODE</option>
                        <option value="INFRASTRUCTURE">INFRASTRUCTURE</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-[var(--foreground)]">Severity</label>
                      <select
                        value={defectForm.severity}
                        onChange={(e) =>
                          setDefectForm((f) => ({
                            ...f,
                            severity: e.target.value as DefectSeverity,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2 py-1.5 text-[var(--foreground)]"
                      >
                        <option value="LOW">LOW</option>
                        <option value="MEDIUM">MEDIUM</option>
                        <option value="HIGH">HIGH</option>
                        <option value="CRITICAL">CRITICAL</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Linked FMEA Control (Optional)
                    </label>
                    <select
                      value={defectForm.fmeaItemId}
                      onChange={(e) =>
                        setDefectForm((f) => ({ ...f, fmeaItemId: e.target.value }))
                      }
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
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
                    <label className="block font-medium text-[var(--foreground)]">Description</label>
                    <textarea
                      required
                      rows={3}
                      value={defectForm.description}
                      onChange={(e) =>
                        setDefectForm((f) => ({ ...f, description: e.target.value }))
                      }
                      placeholder="Observed symptoms, affected document ref, and corrective action needed"
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                    />
                  </div>

                  <LoadingButton
                    type="submit"
                    loading={creatingDefect}
                    loadingText="Logging defect..."
                    className="w-full rounded-md bg-[var(--primary)] px-3 py-2 font-medium text-[var(--primary-foreground)] hover:opacity-90"
                  >
                    Record Defect
                  </LoadingButton>
                </form>
              }
              right={
                <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                  <h3 className="text-sm font-semibold text-[var(--foreground)]">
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
                        <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                          <tr>
                            <th className="px-3 py-2 font-medium">Code / Module</th>
                            <th className="px-3 py-2 font-medium">Title &amp; 4M Cause</th>
                            <th className="px-3 py-2 font-medium">Severity</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 text-right font-medium">Workflow</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {data.defects.map((d) => (
                            <tr key={d.id} className="hover:bg-[var(--accent)]/60">
                              <td className="px-3 py-2.5 align-top">
                                <div className="font-mono font-semibold text-[var(--foreground)]">
                                  {d.defectCode}
                                </div>
                                <div className="font-mono text-[10px] text-[var(--muted-foreground)]">
                                  {d.module}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 align-top">
                                <div className="font-medium text-[var(--foreground)]">{d.title}</div>
                                <div className="text-[11px] text-[var(--muted-foreground)]">
                                  4M: {d.rootCauseCategory} • Reported by {d.reportedBy.name}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 align-top font-mono text-[var(--foreground)]">
                                {d.severity}
                              </td>
                              <td className="px-3 py-2.5 align-top font-mono text-[var(--foreground)]">
                                {d.status}
                              </td>
                              <td className="px-3 py-2.5 align-top text-right">
                                {d.status !== "RESOLVED" ? (
                                  <LoadingButton
                                    type="button"
                                    loading={updatingDefectId === d.id}
                                    loadingText="Saving..."
                                    onClick={() => void handleDefectStatus(d.id, "RESOLVED")}
                                    className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                                  >
                                    Resolve
                                  </LoadingButton>
                                ) : (
                                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                    Resolved
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              }
            />
          ) : (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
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
                    <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Code / Module</th>
                        <th className="px-3 py-2 font-medium">Title &amp; 4M Cause</th>
                        <th className="px-3 py-2 font-medium">Severity</th>
                        <th className="px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {data.defects.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-mono font-semibold">{d.defectCode}</div>
                            <div className="font-mono text-[10px] text-[var(--muted-foreground)]">
                              {d.module}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="font-medium">{d.title}</div>
                            <div className="text-[11px] text-[var(--muted-foreground)]">
                              4M: {d.rootCauseCategory} • Reported by {d.reportedBy.name}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono">{d.severity}</td>
                          <td className="px-3 py-2.5 align-top font-mono">{d.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PDCA TRACKER */}
      {activeTab === "pdca" && (
        canWrite ? (
          <ResponsiveResizableSplit
            storageKey="stockflow-layout-tqm-pdca"
            defaultLeftPercent={34}
            minLeftPercent={26}
            maxLeftPercent={50}
            minRightPercent={45}
            leftId="pdca-form"
            rightId="pdca-log"
            left={
              <form
                onSubmit={handleCreatePdca}
                className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 text-xs"
              >
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  Start PDCA Improvement Cycle
                </h3>
                <div>
                  <label className="block font-medium text-[var(--foreground)]">Cycle Name</label>
                  <input
                    type="text"
                    required
                    value={pdcaForm.cycleName}
                    onChange={(e) => setPdcaForm((f) => ({ ...f, cycleName: e.target.value }))}
                    placeholder="e.g. Reduce GRN vendor packaging damage"
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--foreground)]">Plan</label>
                  <textarea
                    required
                    rows={2}
                    value={pdcaForm.planText}
                    onChange={(e) => setPdcaForm((f) => ({ ...f, planText: e.target.value }))}
                    placeholder="Hypothesis and corrective intervention plan"
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Baseline Metric
                    </label>
                    <input
                      type="text"
                      required
                      value={pdcaForm.baselineMetric}
                      onChange={(e) =>
                        setPdcaForm((f) => ({ ...f, baselineMetric: e.target.value }))
                      }
                      placeholder="e.g. 5.03ms seq"
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2 py-1.5 text-[var(--foreground)]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--foreground)]">
                      Target Metric
                    </label>
                    <input
                      type="text"
                      required
                      value={pdcaForm.targetMetric}
                      onChange={(e) =>
                        setPdcaForm((f) => ({ ...f, targetMetric: e.target.value }))
                      }
                      placeholder="e.g. < 1.0ms GIN"
                      className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2 py-1.5 text-[var(--foreground)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-[var(--foreground)]">
                    Measured Result
                  </label>
                  <input
                    type="text"
                    value={pdcaForm.measuredMetric}
                    onChange={(e) =>
                      setPdcaForm((f) => ({ ...f, measuredMetric: e.target.value }))
                    }
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-[var(--foreground)]"
                  />
                </div>
                <LoadingButton
                  type="submit"
                  loading={creatingPdca}
                  loadingText="Creating PDCA..."
                  className="w-full rounded-md bg-[var(--primary)] px-3 py-2 font-medium text-[var(--primary-foreground)] hover:opacity-90"
                >
                  Create PDCA Cycle
                </LoadingButton>
              </form>
            }
            right={
              <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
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
                          className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-4 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-[var(--foreground)]">
                                {p.cycleName}
                              </span>
                              <span className="ml-2 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--foreground)]">
                                {p.status}
                              </span>
                            </div>
                            {p.status !== "COMPLETED" && nextStage && (
                              <LoadingButton
                                type="button"
                                loading={updatingPdcaId === p.id}
                                loadingText="Advancing..."
                                onClick={() => void handlePdcaStage(p.id, nextStage)}
                                className="rounded border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
                              >
                                Advance → {nextStage}
                              </LoadingButton>
                            )}
                          </div>
                          <p className="mt-1.5 text-[var(--muted-foreground)]">{p.planText}</p>
                          <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] text-[var(--muted-foreground)]">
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
            }
          />
        ) : (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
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
                {data.pdcaActions.map((p) => (
                  <div key={p.id} className="rounded-md border border-[var(--border)] p-4 text-xs">
                    <span className="font-semibold text-[var(--foreground)]">{p.cycleName}</span>
                    <span className="ml-2 rounded border border-[var(--border)] px-2 py-0.5 font-mono text-[10px]">
                      {p.status}
                    </span>
                    <p className="mt-1.5 text-[var(--muted-foreground)]">{p.planText}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}
