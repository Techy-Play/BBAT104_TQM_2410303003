"use client";

import { Activity, AlertTriangle, BarChart3, Clock, Search, TrendingUp, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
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
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { EmptyState } from "@/components/ui/loading";
import { ResponsiveResizableSplit } from "@/components/ui/resizable";
import type { DashboardAnalyticsPayload } from "@/server/analytics";

export function DashboardAnalytics({
  analytics,
  currencySymbol,
}: {
  analytics: DashboardAnalyticsPayload;
  currencySymbol: string;
}) {
  const [txQuery, setTxQuery] = useState("");
  const [txTypeFilter, setTxTypeFilter] = useState("ALL");

  const availableTxTypes = useMemo(
    () => Array.from(new Set(analytics.recentMovements.map((m) => m.type))).sort(),
    [analytics.recentMovements],
  );

  const filteredMovements = useMemo(() => {
    const q = txQuery.trim().toLowerCase();
    return analytics.recentMovements.filter((m) => {
      if (txTypeFilter !== "ALL" && m.type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        m.productSku.toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        m.warehouseCode.toLowerCase().includes(q) ||
        m.type.toLowerCase().includes(q) ||
        (m.referenceCode ?? "").toLowerCase().includes(q) ||
        m.performedByName.toLowerCase().includes(q)
      );
    });
  }, [analytics.recentMovements, txQuery, txTypeFilter]);

  const movementChartCard = (
    <div className="h-full rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Stock Movement Trend (Live 30-Day Ledger)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            Actual inbound vs. outbound units aggregated from PostgreSQL{" "}
            <code className="font-mono">StockMovement</code>.
          </p>
        </div>
        <Activity className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
      </div>

      {analytics.movementTrend.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No movements recorded in the last 30 days"
            description="Post GRN receipts, material issues, or transfers to populate live movement history."
          />
        </div>
      ) : (
        <div className="mt-4 h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={analytics.movementTrend}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
              <XAxis dataKey="date" fontSize={11} stroke="var(--chart-axis)" />
              <YAxis fontSize={11} stroke="var(--chart-axis)" />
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
                dataKey="inboundUnits"
                name="Inbound Units"
                fill="var(--chart-inbound)"
                radius={[3, 3, 0, 0]}
              />
              <Bar
                dataKey="outboundUnits"
                name="Outbound Units"
                fill="var(--chart-primary)"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );

  const valuationChartCard = (
    <div className="h-full rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Stock Valuation by Category (Global WAC)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            30d Turnover Ratio:{" "}
            <strong className="font-mono text-[var(--foreground)]">
              {analytics.turnoverOverall.turnoverRatio30d}x
            </strong>{" "}
            ({analytics.turnoverOverall.issuedUnits30d} issued /{" "}
            {analytics.turnoverOverall.currentOnHandUnits} on-hand units)
          </p>
        </div>
        <BarChart3 className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
      </div>

      {analytics.categoryValuation.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No active catalog valuation available"
            description="Create active products with stock balances to visualize category valuation."
          />
        </div>
      ) : (
        <div className="mt-4 h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={analytics.categoryValuation}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
              <XAxis dataKey="category" fontSize={11} stroke="var(--chart-axis)" />
              <YAxis fontSize={11} stroke="var(--chart-axis)" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--popover)",
                  borderColor: "var(--border)",
                  color: "var(--foreground)",
                  fontSize: "12px",
                  borderRadius: "6px",
                }}
                formatter={(value: number) =>
                  `${currencySymbol}${Number(value).toLocaleString("en-IN")}`
                }
              />
              <Bar
                dataKey="valuationInr"
                name={`Valuation (${currencySymbol})`}
                fill="var(--chart-primary)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Resizable Movement Trend & Category Valuation Charts on Desktop */}
      <ResponsiveResizableSplit
        storageKey="stockflow-layout-dashboard-charts"
        defaultLeftPercent={50}
        minLeftPercent={32}
        maxLeftPercent={68}
        minRightPercent={32}
        leftId="movement-chart"
        rightId="valuation-chart"
        left={movementChartCard}
        right={valuationChartCard}
      />

      {/* Fast / Slow Moving Velocity + Low Stock Alerts */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Fast-Moving SKUs (30d Issue Out)
            </h3>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          {analytics.fastMovingProducts.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="No material issues in last 30 days"
                description="Fast-moving velocity ranks actual ISSUE_OUT movements without fabricated rates."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] text-xs">
              {analytics.fastMovingProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-mono font-semibold text-[var(--foreground)]">
                      {p.sku}
                    </div>
                    <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                      {p.name}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {p.issuedUnits30d} out
                    </div>
                    <div className="text-[10px] text-[var(--muted-foreground)]">
                      {p.turnoverRatio}x ratio
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Slow-Moving Stocked SKUs
            </h3>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          {analytics.slowMovingProducts.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="No stocked SKUs available"
                description="Stocked items with minimal 30-day issue velocity appear here."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] text-xs">
              {analytics.slowMovingProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-mono font-semibold text-[var(--foreground)]">
                      {p.sku}
                    </div>
                    <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                      {p.name}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <div className="text-[var(--foreground)]">{p.currentOnHand} on hand</div>
                    <div className="text-[10px] text-[var(--muted-foreground)]">
                      {p.issuedUnits30d} out / 30d
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Low-Stock Watchlist
            </h3>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          {analytics.lowStockItems.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="All active products above minimum stock"
                description="Zero items currently below reorder threshold."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] text-xs">
              {analytics.lowStockItems.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <Link
                      href={`/products?q=${encodeURIComponent(p.sku)}`}
                      className="truncate font-mono font-semibold text-[var(--foreground)] underline decoration-[var(--muted-foreground)]/50 underline-offset-2 hover:decoration-[var(--foreground)]"
                    >
                      {p.sku}
                    </Link>
                    <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                      {p.name}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <span className="font-semibold text-rose-500">
                      {p.currentOnHand} / {p.minStockLevel}
                    </span>
                    <div className="text-[10px] text-[var(--muted-foreground)]">
                      Reorder +{p.reorderQty}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Inventory Transactions Table */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Recent Inventory Transactions
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
              Latest immutable stock ledger entries across all warehouses.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {analytics.recentMovements.length > 0 && (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
                  <input
                    type="search"
                    value={txQuery}
                    onChange={(e) => setTxQuery(e.target.value)}
                    placeholder="Search SKU, product, ref, actor..."
                    aria-label="Search recent inventory transactions"
                    className="h-8 w-56 rounded-md border border-[var(--border)] bg-[var(--background)] pl-8 pr-7 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)] sm:w-64"
                  />
                  {txQuery && (
                    <button
                      type="button"
                      onClick={() => setTxQuery("")}
                      aria-label="Clear transaction search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <select
                  value={txTypeFilter}
                  onChange={(e) => setTxTypeFilter(e.target.value)}
                  aria-label="Filter recent transactions by movement type"
                  className="h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
                >
                  <option value="ALL">All Types ({analytics.recentMovements.length})</option>
                  {availableTxTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </>
            )}
            <Link
              href="/inventory"
              className="text-xs font-medium text-[var(--foreground)] underline decoration-[var(--muted-foreground)]/50 underline-offset-2 hover:decoration-[var(--foreground)]"
            >
              View Full Ledger →
            </Link>
          </div>
        </div>

        {analytics.recentMovements.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No stock movements posted yet"
              description="Ledger movements appear immediately after stock initialization, GRNs, issues, returns, or transfers."
            />
          </div>
        ) : filteredMovements.length === 0 ? (
          <div className="mt-4 rounded-md border border-dashed border-[var(--border)] px-4 py-6 text-center text-xs text-[var(--muted-foreground)]">
            <p>No recent transactions match &ldquo;{txQuery || txTypeFilter}&rdquo;.</p>
            <button
              type="button"
              onClick={() => {
                setTxQuery("");
                setTxTypeFilter("ALL");
              }}
              className="mt-2 rounded-md border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            {(txQuery.trim() !== "" || txTypeFilter !== "ALL") && (
              <p className="mb-2 text-[11px] text-[var(--muted-foreground)]">
                Showing {filteredMovements.length} of {analytics.recentMovements.length} recent
                transactions
              </p>
            )}
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Product</th>
                  <th className="px-3 py-2 font-medium">Warehouse</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Delta</th>
                  <th className="px-3 py-2 font-medium">Resulting</th>
                  <th className="px-3 py-2 font-medium">Reference / Actor</th>
                  <th className="px-3 py-2 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--accent)]/60">
                    <td className="px-3 py-2">
                      <span className="font-mono font-semibold text-[var(--foreground)]">
                        {m.productSku}
                      </span>
                      <div className="text-[11px] text-[var(--muted-foreground)]">
                        {m.productName}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--foreground)]">
                      {m.warehouseCode}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-[var(--muted-foreground)]">
                      {m.type}
                    </td>
                    <td
                      className={`px-3 py-2 font-mono font-semibold ${
                        m.quantityDelta > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : m.quantityDelta < 0
                            ? "text-rose-500"
                            : "text-amber-500"
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--foreground)]">
                      {m.resultingStock}
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      <div className="font-mono text-[var(--foreground)]">
                        {m.referenceCode ?? "—"}
                      </div>
                      <div className="text-[var(--muted-foreground)]">{m.performedByName}</div>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
                      <FormattedDateTime value={m.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
