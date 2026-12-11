"use client";

import { Search } from "lucide-react";

export function DashboardQuickSearchCard() {
  function openGlobalSearch() {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--foreground)]">
          Q13 Global Quick Search
        </h2>
        <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
          Instantly search products (name, SKU, barcode), suppliers, POs, GRNs, and transfers with
          real millisecond DB/API/Client timing telemetry.
        </p>
      </div>
      <button
        type="button"
        onClick={openGlobalSearch}
        className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <Search className="h-3.5 w-3.5" />
        <span>Launch Quick Search</span>
        <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
          Ctrl+K
        </kbd>
      </button>
    </div>
  );
}
