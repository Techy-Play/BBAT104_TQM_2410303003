"use client";

import { Activity, AlertTriangle, BarChart3, Clock, TrendingUp } from "lucide-react";
import Link from "next/link";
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
import { EmptyState } from "@/components/ui/loading";
import type { DashboardAnalyticsPayload } from "@/server/analytics";
import { FormattedDateTime } from "@/components/ui/formatted-date";

export function DashboardAnalytics({
  analytics,
  currencySymbol,
}: {
  analytics: DashboardAnalyticsPayload;
  currencySymbol: string;
}) {
  return (
    <div className="space-y-6">
      {/* Movement Trend & Category Valuation Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Stock Movement Trend (Live 30-Day Ledger)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Actual inbound vs. outbound units aggregated from PostgreSQL{" "}
                <code className="font-mono">StockMovement</code>.
              </p>
            </div>
            <Activity className="h-4 w-4 shrink-0 text-blue-600" />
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
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar
                    dataKey="inboundUnits"
                    name="Inbound Units"
                    fill="#10b981"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="outboundUnits"
                    name="Outbound Units"
                    fill="#2563eb"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Stock Valuation by Category (Global WAC)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                30d Turnover Ratio:{" "}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {analytics.turnoverOverall.turnoverRatio30d}x
                </strong>{" "}
                ({analytics.turnoverOverall.issuedUnits30d} issued /{" "}
                {analytics.turnoverOverall.currentOnHandUnits} on-hand units)
              </p>
            </div>
            <BarChart3 className="h-4 w-4 shrink-0 text-blue-600" />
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
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip
                    formatter={(value: number) =>
                      `${currencySymbol}${Number(value).toLocaleString("en-IN")}`
                    }
                  />
                  <Bar
                    dataKey="valuationInr"
                    name={`Valuation (${currencySymbol})`}
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Fast / Slow Moving Velocity + Low Stock Alerts */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Fast-Moving SKUs (30d Issue Out)</h3>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          {analytics.fastMovingProducts.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="No material issues in last 30 days"
                description="Fast-moving velocity ranks actual ISSUE_OUT movements without fabricated rates."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {analytics.fastMovingProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-mono font-semibold">{p.sku}</div>
                    <div className="truncate text-[11px] text-slate-500">{p.name}</div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      {p.issuedUnits30d} out
                    </div>
                    <div className="text-[10px] text-slate-500">{p.turnoverRatio}x ratio</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Slow-Moving Stocked SKUs</h3>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          {analytics.slowMovingProducts.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="No stocked SKUs available"
                description="Stocked items with minimal 30-day issue velocity appear here."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {analytics.slowMovingProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-mono font-semibold">{p.sku}</div>
                    <div className="truncate text-[11px] text-slate-500">{p.name}</div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <div>{p.currentOnHand} on hand</div>
                    <div className="text-[10px] text-slate-500">{p.issuedUnits30d} out / 30d</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Low-Stock Watchlist</h3>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          {analytics.lowStockItems.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="All active products above minimum stock"
                description="Zero items currently below reorder threshold."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {analytics.lowStockItems.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <div className="min-w-0 pr-2">
                    <Link
                      href={`/products?q=${encodeURIComponent(p.sku)}`}
                      className="truncate font-mono font-semibold text-blue-600 hover:underline"
                    >
                      {p.sku}
                    </Link>
                    <div className="truncate text-[11px] text-slate-500">{p.name}</div>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <span className="font-semibold text-rose-600">
                      {p.currentOnHand} / {p.minStockLevel}
                    </span>
                    <div className="text-[10px] text-slate-500">Reorder +{p.reorderQty}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Inventory Transactions Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Recent Inventory Transactions</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Latest immutable stock ledger entries across all warehouses.
            </p>
          </div>
          <Link
            href="/inventory"
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            View Full Ledger →
          </Link>
        </div>

        {analytics.recentMovements.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No stock movements posted yet"
              description="Ledger movements appear immediately after stock initialization, GRNs, issues, returns, or transfers."
            />
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Warehouse</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Delta</th>
                  <th className="px-3 py-2">Resulting</th>
                  <th className="px-3 py-2">Reference / Actor</th>
                  <th className="px-3 py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.recentMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2">
                      <span className="font-mono font-semibold">{m.productSku}</span>
                      <div className="text-[11px] text-slate-500">{m.productName}</div>
                    </td>
                    <td className="px-3 py-2 font-mono">{m.warehouseCode}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{m.type}</td>
                    <td
                      className={`px-3 py-2 font-mono font-semibold ${
                        m.quantityDelta > 0
                          ? "text-emerald-700 dark:text-emerald-300"
                          : m.quantityDelta < 0
                            ? "text-rose-600"
                            : "text-amber-600"
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-3 py-2 font-mono">{m.resultingStock}</td>
                    <td className="px-3 py-2 text-[11px]">
                      <div className="font-mono">{m.referenceCode ?? "—"}</div>
                      <div className="text-slate-500">{m.performedByName}</div>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-500">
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
