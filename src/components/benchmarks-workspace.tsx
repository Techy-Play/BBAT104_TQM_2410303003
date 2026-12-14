"use client";

import type { BenchmarkSearchMethod, Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { Database, Gauge, Info, Play, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { EmptyState, InlineErrorState, LoadingButton } from "@/components/ui/loading";
import { formatInteger } from "@/lib/format";
import type { PostgresPlanSummary } from "@/lib/explain-plan";

export interface BenchmarkRunRow {
  id: string;
  datasetSize: number;
  searchMethod: BenchmarkSearchMethod;
  filterProfile: string;
  queryText: string;
  iterations: number;
  isWarmRun: boolean;
  resultCount: number;
  minDbMs: number;
  avgDbMs: number;
  medianDbMs: number;
  maxDbMs: number;
  avgApiMs: number;
  avgClientMs: number;
  createdAt: string;
  executedBy: { id: string; name: string; role: Role };
}

export function BenchmarksWorkspace({
  userRole,
  permissions,
  initialDatasets,
  initialRuns,
}: {
  userRole: Role;
  permissions?: string[];
  initialDatasets: Record<1000 | 10000 | 25000, number>;
  initialRuns: BenchmarkRunRow[];
}) {
  const { pushToast } = useAppUi();
  const canSeed =
    hasPermission(userRole, PERMISSIONS.PRODUCT_WRITE, permissions) ||
    hasPermission(userRole, PERMISSIONS.ADMIN_SETTINGS_MANAGE, permissions);

  const [datasets, setDatasets] = useState(initialDatasets);
  const [runs, setRuns] = useState<BenchmarkRunRow[]>(initialRuns);
  const [seedingSize, setSeedingSize] = useState<number | null>(null);

  const [datasetSize, setDatasetSize] = useState<1000 | 10000 | 25000>(10000);
  const [searchMethod, setSearchMethod] =
    useState<BenchmarkSearchMethod>("INDEXED_BTREE_GIN");
  const [filterProfile, setFilterProfile] = useState<
    "NAME_SUBSTRING" | "SKU_EXACT" | "CATEGORY_AND_PRICE"
  >("NAME_SUBSTRING");
  const [queryText, setQueryText] = useState("Proximity Sensor");
  const [iterations, setIterations] = useState(5);
  const [isWarmRun, setIsWarmRun] = useState(true);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [latestPlan, setLatestPlan] = useState<{
    runId: string;
    method: BenchmarkSearchMethod;
    datasetSize: number;
    iterationTimings: number[];
    queryPlan: PostgresPlanSummary;
  } | null>(null);

  async function refreshHistory() {
    const res = await fetch("/api/benchmarks");
    if (res.ok) {
      const data = await res.json();
      setDatasets(data.datasets);
      setRuns(data.runs);
    }
  }

  async function handleSeedDataset(size: 1000 | 10000 | 25000) {
    setSeedingSize(size);
    try {
      const res = await fetch("/api/benchmarks/seed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetSize: size }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Seed failed", message: data.error });
        return;
      }
      setDatasets((prev) => ({ ...prev, [size]: data.rowCount }));
      pushToast({
        type: "success",
        title: `Dataset ${formatInteger(size)} ready`,
        message: `${formatInteger(data.rowCount)} isolated rows verified.`,
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to seed dataset." });
    } finally {
      setSeedingSize(null);
    }
  }

  async function handleRunBenchmark(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setRunError(null);
    const t0 = performance.now();

    try {
      const res = await fetch("/api/benchmarks/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          datasetSize,
          searchMethod,
          filterProfile,
          queryText,
          iterations,
          isWarmRun,
        }),
      });
      const data = await res.json();
      const totalClientMs = Number((performance.now() - t0).toFixed(2));
      const perIterClientMs = Number((totalClientMs / Math.max(1, iterations)).toFixed(2));

      if (!res.ok) {
        setRunError(data.error ?? "Benchmark failed.");
        return;
      }

      // Persist real measured browser client elapsed time for this run
      await fetch(`/api/benchmarks/${data.benchmark.id}/client-timing`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientMs: perIterClientMs }),
      });

      setLatestPlan({
        runId: data.benchmark.id,
        method: searchMethod,
        datasetSize,
        iterationTimings: data.iterationDbTimingsMs,
        queryPlan: data.queryPlan,
      });

      pushToast({
        type: "success",
        title: "Benchmark recorded",
        message: `Avg DB ${data.benchmark.avgDbMs}ms | Median ${data.benchmark.medianDbMs}ms`,
      });
      await refreshHistory();
    } catch {
      setRunError("Network failure while executing benchmark.");
    } finally {
      setRunning(false);
    }
  }

  // Build real chart data from persisted runs only (grouped by scale + method)
  const chartData = ([1000, 10000, 25000] as const)
    .map((size) => {
      const indexedRuns = runs.filter(
        (r) => r.datasetSize === size && r.searchMethod === "INDEXED_BTREE_GIN",
      );
      const unindexedRuns = runs.filter(
        (r) => r.datasetSize === size && r.searchMethod === "UNINDEXED_SEQ_SCAN",
      );
      if (indexedRuns.length === 0 && unindexedRuns.length === 0) return null;

      const avg = (arr: BenchmarkRunRow[]) =>
        arr.length > 0
          ? Number(
              (arr.reduce((s, r) => s + r.avgDbMs, 0) / arr.length).toFixed(2),
            )
          : 0;

      return {
        scale: `${size / 1000}K Rows`,
        "Indexed (BTREE / GIN)": avg(indexedRuns),
        "Unindexed (Seq Scan)": avg(unindexedRuns),
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
              Q13 Performance Benchmarking Lab (Isolated Datasets)
            </h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
              Executes repeatable controlled comparisons on isolated 1K, 10K, and 25K PostgreSQL
              tables without touching live inventory. All timings use real{" "}
              <code className="font-mono">performance.now()</code> &amp;{" "}
              <code className="font-mono">EXPLAIN (ANALYZE, BUFFERS)</code>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshHistory()}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {/* Isolated Dataset Cards */}
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {([1000, 10000, 25000] as const).map((size) => {
            const count = datasets[size];
            const ready = count >= size;
            return (
              <div
                key={size}
                className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5 font-semibold">
                    <Database className="h-3.5 w-3.5 shrink-0 text-[var(--foreground)]" />
                    <span className="truncate">{formatInteger(size)} Row Table</span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                    {formatInteger(count)} / {formatInteger(size)} seeded
                  </div>
                </div>
                {ready ? (
                  <span className="shrink-0 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Ready
                  </span>
                ) : canSeed ? (
                  <LoadingButton
                    type="button"
                    loading={seedingSize === size}
                    loadingText="Seeding..."
                    onClick={() => void handleSeedDataset(size)}
                    className="shrink-0 rounded bg-[var(--primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-foreground)] hover:opacity-90"
                  >
                    Seed {size / 1000}K
                  </LoadingButton>
                ) : (
                  <span className="shrink-0 text-[11px] text-amber-600">Needs Seed</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Run Configuration Form */}
        <form
          onSubmit={handleRunBenchmark}
          className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
        >
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-[var(--foreground)]" />
            <h2 className="text-sm font-semibold">Configure Controlled Benchmark Run</h2>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium">Dataset Size</label>
              <select
                value={datasetSize}
                onChange={(e) =>
                  setDatasetSize(Number(e.target.value) as 1000 | 10000 | 25000)
                }
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value={1000}>1,000 products</option>
                <option value={10000}>10,000 products</option>
                <option value={25000}>25,000 products</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium">Search Strategy</label>
              <select
                value={searchMethod}
                onChange={(e) =>
                  setSearchMethod(e.target.value as BenchmarkSearchMethod)
                }
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value="INDEXED_BTREE_GIN">Indexed (BTREE + pg_trgm GIN)</option>
                <option value="UNINDEXED_SEQ_SCAN">Unindexed (Sequential Scan)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium">Filter Profile</label>
              <select
                value={filterProfile}
                onChange={(e) => {
                  const prof = e.target.value as typeof filterProfile;
                  setFilterProfile(prof);
                  if (prof === "NAME_SUBSTRING") setQueryText("Proximity Sensor");
                  if (prof === "SKU_EXACT") {
                    setQueryText(
                      `${datasetSize === 1000 ? "BM1K" : datasetSize === 10000 ? "BM10K" : "BM25K"}-00420`,
                    );
                  }
                  if (prof === "CATEGORY_AND_PRICE") setQueryText("ELEC");
                }}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value="NAME_SUBSTRING">Name Substring (ILIKE %term%)</option>
                <option value="SKU_EXACT">Exact SKU Lookup</option>
                <option value="CATEGORY_AND_PRICE">Category + Price Range + Sort</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium">Iterations (1–15)</label>
              <input
                type="number"
                min={1}
                max={15}
                required
                value={iterations}
                onChange={(e) => setIterations(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium">Query Text / Parameter</label>
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-[#A3A3A3]">
            <input
              type="checkbox"
              checked={isWarmRun}
              onChange={(e) => setIsWarmRun(e.target.checked)}
              className="rounded border-zinc-300"
            />
            <span>Run 1 untimed warm-up query before timing (Warm Cache Run)</span>
          </label>

          <div className="flex items-start gap-2 rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3 text-[11px] text-[var(--muted-foreground)]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
            <span>
              <strong className="text-[var(--foreground)]">Caching &amp; Warm-Up Note:</strong> Cold runs incur Neon TCP/TLS setup and
              disk page reads (<code className="font-mono">Shared Read Blocks</code>), whereas warm
              runs hit PostgreSQL <code className="font-mono">shared_buffers</code>.
            </span>
          </div>

          {runError && (
            <InlineErrorState
              title="Benchmark error"
              message={runError}
              onRetry={() => void handleRunBenchmark({ preventDefault: () => {} } as React.FormEvent)}
            />
          )}

          <LoadingButton
            type="submit"
            loading={running}
            loadingText="Executing SQL iterations..."
            className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Isolated Benchmark</span>
          </LoadingButton>
        </form>

        {/* Latest Query Plan + Measured Comparison Chart */}
        <div className="space-y-4 lg:col-span-7">
          {latestPlan && (
            <div className="rounded-lg border border-zinc-200 bg-white p-5 text-xs dark:border-[#292929] dark:bg-[#141414]">
              <h3 className="text-sm font-semibold">
                Latest PostgreSQL EXPLAIN (ANALYZE, BUFFERS) Telemetry
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-zinc-200 p-3 dark:border-[#292929]">
                  <div className="text-[11px] text-zinc-500">Scan Nodes Used</div>
                  <div className="mt-1 font-mono font-semibold text-sky-600 dark:text-sky-400">
                    {latestPlan.queryPlan.scanNodes.join(" → ") || latestPlan.queryPlan.topNodeType}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-200 p-3 dark:border-[#292929]">
                  <div className="text-[11px] text-zinc-500">PostgreSQL Indexes</div>
                  <div className="mt-1 font-mono font-semibold">
                    {latestPlan.queryPlan.indexNames.length > 0
                      ? latestPlan.queryPlan.indexNames.join(", ")
                      : "None (Seq Scan)"}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-200 p-3 dark:border-[#292929]">
                  <div className="text-[11px] text-zinc-500">Plan Execution / Buffers</div>
                  <div className="mt-1 font-mono">
                    {latestPlan.queryPlan.executionTimeMs.toFixed(2)}ms | Hit:{" "}
                    {latestPlan.queryPlan.sharedHitBlocks} / Read:{" "}
                    {latestPlan.queryPlan.sharedReadBlocks}
                  </div>
                </div>
              </div>
              <div className="mt-3 font-mono text-[11px] text-zinc-500">
                Per-iteration DB latencies (ms): [{latestPlan.iterationTimings.join(", ")}]
              </div>
            </div>
          )}

          <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
            <h2 className="text-sm font-semibold">
              Measured Indexed vs. Unindexed Mean DB Latency (ms)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Generated strictly from saved <code className="font-mono">PerformanceBenchmark</code>{" "}
              runs below.
            </p>
            {chartData.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No benchmark measurements recorded yet"
                  description="Run both Indexed and Unindexed benchmarks across 1K, 10K, or 25K datasets to compare actual DB latencies."
                />
              </div>
            ) : (
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="scale" fontSize={12} stroke="var(--chart-axis)" />
                    <YAxis fontSize={12} unit="ms" stroke="var(--chart-axis)" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--popover)",
                        borderColor: "var(--border)",
                        color: "var(--foreground)",
                        fontSize: "12px",
                        borderRadius: "6px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Indexed (BTREE / GIN)" fill="var(--chart-info)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Unindexed (Seq Scan)" fill="var(--chart-danger)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Preserved Benchmark Results Table */}
      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <h2 className="text-sm font-semibold">Recorded Benchmark History ({runs.length})</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2">Scale &amp; Strategy</th>
                <th className="px-3 py-2">Profile / Query</th>
                <th className="px-3 py-2">Run Mode</th>
                <th className="px-3 py-2">Rows</th>
                <th className="px-3 py-2">DB Min / Avg / Med / Max (ms)</th>
                <th className="px-3 py-2">API / Client (ms)</th>
                <th className="px-3 py-2">Executed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-zinc-500">
                    No benchmark runs persisted yet.
                  </td>
                </tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold">
                        {formatInteger(r.datasetSize)} rows
                      </div>
                      <span
                        className={`mt-0.5 inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          r.searchMethod === "INDEXED_BTREE_GIN"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {r.searchMethod}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-[11px]">{r.filterProfile}</div>
                      <div className="text-[11px] text-zinc-500">{r.queryText}</div>
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">
                      {r.isWarmRun ? "Warm" : "Cold"} ({r.iterations}x)
                    </td>
                    <td className="px-3 py-2.5 font-mono">{r.resultCount}</td>
                    <td className="px-3 py-2.5 font-mono">
                      {r.minDbMs} / <strong>{r.avgDbMs}</strong> / {r.medianDbMs} / {r.maxDbMs}
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      {r.avgApiMs}ms / {r.avgClientMs > 0 ? `${r.avgClientMs}ms` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-zinc-500">
                      <div>{r.executedBy.name}</div>
                      <div>
                        <FormattedDateTime value={r.createdAt} />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
