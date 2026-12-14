"use client";

import type { Role } from "@prisma/client";
import { Download, FileBarChart2, FileSpreadsheet, FileText, Lock, Timer } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";
import {
  EmptyState,
  InlineErrorState,
  LoadingButton,
  TableSkeleton,
} from "@/components/ui/loading";
import type { CellValue } from "@/lib/export-utils";
import type { ReportType } from "@/server/reports";

interface ReportJsonPayload {
  type: ReportType;
  title: string;
  subtitle: string;
  columns: string[];
  rows: CellValue[][];
  summary: Record<string, string | number>;
  totalRows: number;
  totalAvailable: number;
  rowLimit: number;
  isTruncated: boolean;
  timing: { dbMs: number; apiMs: number };
}

const REPORT_OPTIONS: Array<{ value: ReportType; label: string; description: string }> = [
  {
    value: "stock",
    label: "Warehouse Stock Report",
    description: "Live StockBalance positions vs. minimum stock thresholds",
  },
  {
    value: "valuation",
    label: "Stock Valuation Report",
    description: "Global WAC On-Hand valuation + separate In-Transit valuation",
  },
  {
    value: "movements",
    label: "Movement Ledger Report",
    description: "Immutable StockMovement audit trail with previous/resulting stock",
  },
  {
    value: "low_stock",
    label: "Low-Stock & Reorder Report",
    description: "Active SKUs at/below min level with suggested reorder quantities",
  },
  {
    value: "purchases",
    label: "Purchase & Fulfillment Report",
    description: "PO approvals, ordered vs. accepted GRN quantities & totals",
  },
  {
    value: "sales",
    label: "POS & B2B Sales Report",
    description: "Unified retail cashier billing & B2B portal order revenues",
  },
  {
    value: "user_activity",
    label: "User Activity Audit Report",
    description: "Server-side AuditLog actions, denials, and actor history",
  },
];

export function ReportsWorkspace({
  userRole,
  canExport,
  warehouses,
  categories,
  suppliers,
}: {
  userRole: Role;
  canExport: boolean;
  warehouses: Array<{ id: string; code: string; name: string }>;
  categories: Array<{ id: string; name: string }>;
  suppliers: Array<{ id: string; code: string; name: string }>;
}) {
  const { pushToast } = useAppUi();
  const [reportType, setReportType] = useState<ReportType>("stock");
  const [warehouseId, setWarehouseId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [q, setQ] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportJsonPayload | null>(null);
  const [clientMs, setClientMs] = useState<number | null>(null);
  const [exportingFormat, setExportingFormat] = useState<"csv" | "xlsx" | "pdf" | null>(null);

  const buildQueryString = useCallback(
    (format: "json" | "csv" | "xlsx" | "pdf") => {
      const sp = new URLSearchParams({ type: reportType, format });
      if (warehouseId) sp.set("warehouseId", warehouseId);
      if (categoryId) sp.set("categoryId", categoryId);
      if (supplierId) sp.set("supplierId", supplierId);
      if (dateFrom) sp.set("dateFrom", dateFrom);
      if (dateTo) sp.set("dateTo", dateTo);
      if (q.trim()) sp.set("q", q.trim());
      return sp.toString();
    },
    [reportType, warehouseId, categoryId, supplierId, dateFrom, dateTo, q],
  );

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    const t0 = performance.now();
    try {
      const res = await fetch(`/api/reports?${buildQueryString("json")}`);
      const data = await res.json();
      const elapsed = Number((performance.now() - t0).toFixed(2));
      if (!res.ok) {
        setError(data.error ?? "Failed to generate report.");
        setReport(null);
        return;
      }
      setReport(data as ReportJsonPayload);
      setClientMs(elapsed);
    } catch {
      setError("Network failure while loading report.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchReport();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [fetchReport]);

  async function handleExport(format: "csv" | "xlsx" | "pdf") {
    setExportingFormat(format);
    try {
      const res = await fetch(`/api/reports?${buildQueryString(format)}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        pushToast({
          type: "error",
          title: "Export rejected",
          message: data.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      a.download = match?.[1] ?? `stockflow-${reportType}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast({
        type: "success",
        title: `Exported ${format.toUpperCase()}`,
        message: `${report?.totalRows ?? 0} rows downloaded.`,
      });
    } catch {
      pushToast({
        type: "error",
        title: "Export failed",
        message: "Network failure during report download.",
      });
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileBarChart2 className="h-5 w-5 text-[var(--foreground)]" />
              <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                Operational Reports &amp; Exports
              </h1>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
              Live server-side reports generated from PostgreSQL with CSV/XLSX formula-injection
              protection and role-governed exports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport ? (
              <>
                <LoadingButton
                  type="button"
                  loading={exportingFormat === "csv"}
                  loadingText="CSV..."
                  disabled={loading || !!error}
                  onClick={() => void handleExport("csv")}
                  className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#111111] dark:text-[#F5F5F5]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </LoadingButton>
                <LoadingButton
                  type="button"
                  loading={exportingFormat === "xlsx"}
                  loadingText="XLSX..."
                  disabled={loading || !!error}
                  onClick={() => void handleExport("xlsx")}
                  className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Export XLSX</span>
                </LoadingButton>
                <LoadingButton
                  type="button"
                  loading={exportingFormat === "pdf"}
                  loadingText="PDF..."
                  disabled={loading || !!error}
                  onClick={() => void handleExport("pdf")}
                  className="rounded-md bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Export PDF</span>
                </LoadingButton>
              </>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                <Lock className="h-3.5 w-3.5" />
                <span>{userRole}: View-Only (Exports Require Manager/Admin)</span>
              </div>
            )}
          </div>
        </div>

        {/* Report Selector Tabs */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {REPORT_OPTIONS.map((opt) => {
            const active = reportType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setReportType(opt.value)}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? "border-[var(--foreground)] bg-[var(--accent)]"
                    : "border-zinc-200 hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#242424]"
                }`}
              >
                <div className="text-xs font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                  {opt.label}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">{opt.description}</div>
              </button>
            );
          })}
        </div>

        {/* Filter Bar */}
        <div className="mt-4 grid gap-2.5 border-t border-zinc-100 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-6 dark:border-[#292929]">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter SKU / name / PO#..."
            aria-label="Filter report query"
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          />
          <select
            aria-label="Filter report warehouse"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter report category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter report supplier"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          >
            <option value="">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Report start date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          />
          <input
            type="date"
            aria-label="Report end date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-[#292929] dark:bg-[#111111]"
          />
        </div>
      </div>

      {/* Summary & Timing Telemetry */}
      {report && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-5 py-3 text-xs dark:border-[#292929] dark:bg-[#141414]">
          <div className="flex flex-wrap items-center gap-4">
            {Object.entries(report.summary).map(([label, val]) => (
              <div key={label}>
                <span className="text-zinc-500">{label}: </span>
                <strong className="font-mono text-zinc-900 dark:text-[#F5F5F5]">{val}</strong>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
            <Timer className="h-3.5 w-3.5 text-[var(--foreground)]" />
            <span>
              DB: <strong>{report.timing.dbMs}ms</strong> | API:{" "}
              <strong>{report.timing.apiMs}ms</strong> | Client:{" "}
              <strong>{clientMs ?? 0}ms</strong>
            </span>
          </div>
        </div>
      )}

      {report && !loading && report.isTruncated && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Preview capped at {report.totalRows.toLocaleString("en-IN")} of{" "}
          <strong>{report.totalAvailable.toLocaleString("en-IN")}</strong> matching records (limit:{" "}
          {report.rowLimit.toLocaleString("en-IN")}). CSV/XLSX/PDF exports scale up to 10,000 rows,
          or narrow filters to inspect remaining records.
        </div>
      )}

      {error && (
        <InlineErrorState
          title="Unable to generate report"
          message={error}
          onRetry={() => void fetchReport()}
        />
      )}

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : !error && report && report.rows.length === 0 ? (
        <EmptyState
          title="No matching records for this report"
          description="Adjust warehouse, category, supplier, or date filters to view operational rows."
        />
      ) : (
        report && (
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-[#292929] dark:bg-[#141414]">
            <div className="border-b border-zinc-200 px-5 py-3 dark:border-[#292929]">
              <h2 className="text-sm font-semibold">{report.title}</h2>
              <p className="text-[11px] text-zinc-500">{report.subtitle}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    {report.columns.map((col) => (
                      <th key={col} className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {report.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-zinc-50/70 dark:hover:bg-[#242424]">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="whitespace-nowrap px-3.5 py-2 font-mono text-[11px]">
                          {cell ?? "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </div>
  );
}
