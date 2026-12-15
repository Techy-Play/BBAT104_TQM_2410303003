"use client";

import {
  ArrowRight,
  Building2,
  Loader2,
  Package,
  PackageCheck,
  Search,
  ShoppingCart,
  Timer,
  Truck,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { notifyNavigationStart } from "@/components/navigation-progress";
import { InlineErrorState } from "@/components/ui/loading";
import { getDeviceCache, setDeviceCache } from "@/lib/device-cache";

interface QuickSearchPayload {
  results: {
    products: Array<{
      id: string;
      sku: string;
      barcode: string | null;
      name: string;
      status: string;
      weightedAvgCost: number;
      href: string;
    }>;
    suppliers: Array<{ id: string; code: string; name: string; status: string; href: string }>;
    purchaseOrders: Array<{ id: string; poNumber: string; status: string; href: string }>;
    goodsReceipts: Array<{ id: string; grnNumber: string; status: string; href: string }>;
    transfers: Array<{ id: string; transferNumber: string; status: string; href: string }>;
  };
  totalCount: number;
  timing: { dbMs: number; apiMs: number; searchMethod: string };
}

interface FlatItem {
  key: string;
  label: string;
  sublabel: string;
  badge: string;
  href: string;
  group: "Product" | "Supplier" | "PO" | "GRN" | "Transfer";
}

export function QuickSearch({
  externalOpenTrigger,
}: {
  externalOpenTrigger?: number;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<QuickSearchPayload | null>(null);
  const [clientMs, setClientMs] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (externalOpenTrigger && externalOpenTrigger > 0) {
      setOpen(true);
    }
  }, [externalOpenTrigger]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const executeSearch = useCallback(async (term: string, signal?: AbortSignal) => {
    const trimmed = term.trim();
    if (!trimmed) {
      setData(null);
      setError(null);
      setClientMs(null);
      setLoading(false);
      return;
    }

    const cacheKey = `quick:${trimmed.toLowerCase()}`;
    const cached = getDeviceCache<QuickSearchPayload>(cacheKey);
    if (cached) {
      setData(cached);
      setClientMs(0.5);
      setError(null);
      setLoading(false);
    } else {
      setLoading(true);
      setError(null);
    }

    const t0 = performance.now();
    try {
      const res = await fetch(`/api/search/quick?q=${encodeURIComponent(trimmed)}`, {
        signal,
      });
      const json = await res.json();
      const elapsed = Number((performance.now() - t0).toFixed(2));
      if (!res.ok) {
        if (!cached) {
          setError(json.error ?? "Search request failed.");
          setData(null);
        }
        return;
      }
      const payload = json as QuickSearchPayload;
      setDeviceCache(cacheKey, payload, 45_000);
      setData(payload);
      setClientMs(elapsed);
      setActiveIndex(0);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!cached) {
        setError("Network error while searching. Check connection and retry.");
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void executeSearch(query, controller.signal);
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, executeSearch]);

  const flatItems = useMemo<FlatItem[]>(() => {
    if (!data) return [];
    const items: FlatItem[] = [];
    for (const p of data.results.products) {
      items.push({
        key: `p-${p.id}`,
        label: `${p.sku} — ${p.name}`,
        sublabel: p.barcode ? `Barcode: ${p.barcode}` : "No barcode",
        badge: p.status,
        href: p.href,
        group: "Product",
      });
    }
    for (const s of data.results.suppliers) {
      items.push({
        key: `s-${s.id}`,
        label: `${s.code} — ${s.name}`,
        sublabel: "Supplier directory",
        badge: s.status,
        href: s.href,
        group: "Supplier",
      });
    }
    for (const po of data.results.purchaseOrders) {
      items.push({
        key: `po-${po.id}`,
        label: po.poNumber,
        sublabel: "Purchase Order",
        badge: po.status,
        href: po.href,
        group: "PO",
      });
    }
    for (const g of data.results.goodsReceipts) {
      items.push({
        key: `grn-${g.id}`,
        label: g.grnNumber,
        sublabel: "Goods Receipt Note",
        badge: g.status,
        href: g.href,
        group: "GRN",
      });
    }
    for (const t of data.results.transfers) {
      items.push({
        key: `trf-${t.id}`,
        label: t.transferNumber,
        sublabel: "Warehouse Transfer",
        badge: t.status,
        href: t.href,
        group: "Transfer",
      });
    }
    return items;
  }, [data]);

  function navigateTo(href: string) {
    setOpen(false);
    notifyNavigationStart(href);
    router.push(href);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (flatItems.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (idx - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[activeIndex];
      if (target) navigateTo(target.href);
    }
  }

  const groupIcon = (group: FlatItem["group"]) => {
    switch (group) {
      case "Product":
        return Package;
      case "Supplier":
        return Truck;
      case "PO":
        return ShoppingCart;
      case "GRN":
        return PackageCheck;
      case "Transfer":
        return Building2;
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open global quick search"
        className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <Search className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        <span className="hidden sm:inline">Quick Search...</span>
        <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
          Ctrl+K
        </kbd>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Global Quick Search"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--popover)] shadow-2xl">
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
              {loading ? (
                <Loader2 className="h-4 w-4 shrink-0 text-[var(--foreground)] motion-safe:animate-spin motion-reduce:animate-none" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search products (name, SKU, barcode), suppliers, PO#, GRN#, transfer#..."
                className="w-full bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close quick search"
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-3">
              {!query.trim() && (
                <p className="px-2 py-6 text-center text-xs text-[var(--muted-foreground)]">
                  Type a product name, SKU (e.g. <span className="font-mono">EL-PROX-101</span>),
                  barcode, supplier, PO, GRN, or transfer number. Use ↑/↓ and Enter to navigate.
                </p>
              )}

              {error && (
                <InlineErrorState
                  title="Quick search error"
                  message={error}
                  onRetry={() => void executeSearch(query)}
                />
              )}

              {!error && query.trim() && !loading && data && flatItems.length === 0 && (
                <div className="py-8 text-center text-xs text-[var(--muted-foreground)]">
                  No matching inventory, supplier, procurement, or transfer records found for &ldquo;
                  {query.trim()}&rdquo;.
                </div>
              )}

              {!error && flatItems.length > 0 && (
                <div className="space-y-1">
                  {flatItems.map((item, idx) => {
                    const Icon = groupIcon(item.group);
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigateTo(item.href)}
                        onMouseEnter={() => setActiveIndex(idx)}
                        className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-xs transition-colors ${
                          active
                            ? "bg-[var(--accent)] text-[var(--foreground)]"
                            : "text-[var(--muted-foreground)] hover:bg-[var(--accent)]/60 hover:text-[var(--foreground)]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[var(--foreground)]">{item.label}</div>
                            <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                              {item.group} • {item.sublabel}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded border border-[var(--border)] bg-[var(--secondary)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                            {item.badge}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {data && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--secondary)] px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
                <div className="flex items-center gap-1.5">
                  <Timer className="h-3.5 w-3.5 text-[var(--foreground)]" />
                  <span>
                    <strong className="text-[var(--foreground)]">{data.totalCount}</strong> match(es) | Method:{" "}
                    <span className="font-mono text-[var(--foreground)]">{data.timing.searchMethod}</span>
                  </span>
                </div>
                <div className="font-mono">
                  DB: <strong className="text-[var(--foreground)]">{data.timing.dbMs}ms</strong> | API:{" "}
                  <strong className="text-[var(--foreground)]">{data.timing.apiMs}ms</strong> | Client:{" "}
                  <strong className="text-[var(--foreground)]">{clientMs ?? 0}ms</strong>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
