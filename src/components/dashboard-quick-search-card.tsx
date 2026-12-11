"use client";

import { Search } from "lucide-react";

export function DashboardQuickSearchCard() {
  function openGlobalSearch() {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900 dark:bg-blue-950/30">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Q13 Global Quick Search
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Instantly search products (name, SKU, barcode), suppliers, POs, GRNs, and transfers with
          real millisecond DB/API/Client timing telemetry.
        </p>
      </div>
      <button
        type="button"
        onClick={openGlobalSearch}
        className="inline-flex items-center gap-2 rounded-md border border-blue-300 bg-white px-4 py-2 text-xs font-medium text-blue-700 shadow-xs hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-300"
      >
        <Search className="h-3.5 w-3.5" />
        <span>Launch Quick Search</span>
        <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
          Ctrl+K
        </kbd>
      </button>
    </div>
  );
}
