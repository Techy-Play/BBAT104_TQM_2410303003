"use client";

import type { ProductStatus, ProductUnit, Role } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import {
  AlertTriangle,
  Bookmark,
  Eye,
  Lock,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";
import {
  EmptyState,
  InlineErrorState,
  LoadingButton,
  TableSkeleton,
} from "@/components/ui/loading";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import type { PostgresPlanSummary } from "@/lib/explain-plan";

interface OptionItem {
  id: string;
  code: string;
  name: string;
  status?: string;
}

export interface ProductRow {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  unit: ProductUnit;
  costPrice: number;
  weightedAvgCost: number;
  sellingPrice: number;
  minStockLevel: number;
  reorderQty: number;
  status: ProductStatus;
  totalOnHand: number;
  totalValuation: number;
  stockState: "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";
  category: { id: string; code: string; name: string };
  preferredSupplier: { id: string; code: string; name: string; status: string } | null;
  stockBalances: Array<{
    warehouseId: string;
    quantityOnHand: number;
    warehouse: { id: string; code: string; name: string };
  }>;
}

interface SearchPresetRow {
  id: string;
  name: string;
  filtersJson: Record<string, string>;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

interface ProductDetailMovement {
  id: string;
  movementNumber: string;
  type: string;
  quantityDelta: number;
  previousStock: number;
  resultingStock: number;
  referenceCode: string;
  reason: string;
  createdAt: string;
  warehouse: { code: string; name: string };
  performedBy: { name: string; role: string };
}

interface ProductsWorkspaceProps {
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  categories: OptionItem[];
  suppliers: OptionItem[];
  warehouses: OptionItem[];
  initialProducts: ProductRow[];
  initialTotal: number;
  initialQuery?: string;
  initialPresets: SearchPresetRow[];
}

const inputCls =
  "w-full rounded-md border border-[var(--border)] bg-[var(--input)] px-2.5 py-1.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

export function ProductsWorkspace({
  userRole,
  permissions,
  currencySymbol,
  categories,
  suppliers,
  warehouses,
  initialProducts,
  initialTotal,
  initialQuery = "",
  initialPresets,
}: ProductsWorkspaceProps) {
  const { pushToast } = useAppUi();
  const canWrite = hasPermission(userRole, PERMISSIONS.PRODUCT_WRITE, permissions);
  const canDelete = hasPermission(userRole, PERMISSIONS.PRODUCT_DELETE, permissions);
  const activeSuppliers = suppliers.filter((s) => s.status === "ACTIVE");

  const [products, setProducts] = useState<ProductRow[]>(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Responsive & Resizable panel controls
  const [isDesktop, setIsDesktop] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => {
      setIsDesktop(mq.matches);
      if (!mq.matches) {
        setFiltersOpen(false);
      } else {
        setFiltersOpen(true);
      }
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Q13 Advanced Search Filters & Sorting
  const [q, setQ] = useState(initialQuery);
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("ALL");
  const [stockStatus, setStockStatus] = useState("ALL");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [includePlan, setIncludePlan] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(Math.max(1, Math.ceil(initialTotal / 20)));
  const [timing, setTiming] = useState<{
    dbMs: number;
    apiMs: number;
    clientMs: number;
    searchMethod?: string;
  } | null>(null);
  const [queryPlan, setQueryPlan] = useState<PostgresPlanSummary | null>(null);

  // Saved Search Presets (PROPOSED 5th Q13 Feature — DEC-11 / EXT-01)
  const [presets, setPresets] = useState<SearchPresetRow[]>(initialPresets);
  const [presetName, setPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    sku: "",
    barcode: "",
    name: "",
    description: "",
    categoryId: categories[0]?.id ?? "",
    preferredSupplierId: "",
    unit: "PCS" as ProductUnit,
    costPrice: "100",
    sellingPrice: "140",
    minStockLevel: "10",
    reorderQty: "50",
    openingWarehouseId: "",
    openingQty: "0",
  });

  // Edit modal
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    sku: "",
    barcode: "",
    name: "",
    description: "",
    categoryId: "",
    preferredSupplierId: "",
    unit: "PCS" as ProductUnit,
    costPrice: "0",
    sellingPrice: "0",
    minStockLevel: "0",
    reorderQty: "0",
    status: "ACTIVE" as ProductStatus,
  });

  // Resizable Product Details & Ledger Inspector
  const [inspecting, setInspecting] = useState<{
    product: ProductRow;
    movements: ProductDetailMovement[];
  } | null>(null);
  const [inspectLoadingId, setInspectLoadingId] = useState<string | null>(null);

  const fetchProducts = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      setFetchError(null);
      const t0 = performance.now();
      try {
        const params = new URLSearchParams({
          q,
          categoryId,
          supplierId,
          warehouseId,
          status,
          stockStatus,
          createdFrom,
          createdTo,
          sortBy,
          sortOrder,
          includePlan: includePlan ? "1" : "0",
          page: String(targetPage),
          pageSize: "20",
        });
        const res = await fetch(`/api/products?${params.toString()}`);
        const data = await res.json();
        const clientMs = Number((performance.now() - t0).toFixed(2));
        if (!res.ok) {
          setFetchError(data.error ?? "Failed to query product catalog.");
          return;
        }
        setProducts(data.products);
        setTotal(data.pagination.total);
        setTotalPages(data.pagination.totalPages);
        setTiming({
          dbMs: data.timing.dbMs,
          apiMs: data.timing.apiMs,
          clientMs,
          searchMethod: data.timing.searchMethod,
        });
        setQueryPlan(data.queryPlan ?? null);
      } catch {
        setFetchError("Network failure while fetching products. Please retry.");
      } finally {
        setLoading(false);
      }
    },
    [
      q,
      categoryId,
      supplierId,
      warehouseId,
      status,
      stockStatus,
      createdFrom,
      createdTo,
      sortBy,
      sortOrder,
      includePlan,
      page,
    ],
  );

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void fetchProducts(page);
    }, 180);
    return () => window.clearTimeout(handle);
  }, [fetchProducts, page]);

  function resetAllFilters() {
    setPage(1);
    setQ("");
    setCategoryId("");
    setSupplierId("");
    setWarehouseId("");
    setStatus("ALL");
    setStockStatus("ALL");
    setCreatedFrom("");
    setCreatedTo("");
    setSortBy("createdAt");
    setSortOrder("desc");
  }

  async function handleSavePreset(e: React.FormEvent) {
    e.preventDefault();
    if (!presetName.trim()) return;
    setSavingPreset(true);
    try {
      const res = await fetch("/api/search/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: presetName.trim(),
          filtersJson: {
            q,
            categoryId,
            supplierId,
            warehouseId,
            status,
            stockStatus,
            createdFrom,
            createdTo,
          },
          sortBy,
          sortOrder,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Preset failed", message: data.error });
        return;
      }
      setPresets((prev) => [data.preset, ...prev]);
      setPresetName("");
      pushToast({ type: "success", title: "Saved search preset", message: data.preset.name });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not save preset." });
    } finally {
      setSavingPreset(false);
    }
  }

  function applyPreset(p: SearchPresetRow) {
    setPage(1);
    setQ(p.filtersJson.q ?? "");
    setCategoryId(p.filtersJson.categoryId ?? "");
    setSupplierId(p.filtersJson.supplierId ?? "");
    setWarehouseId(p.filtersJson.warehouseId ?? "");
    setStatus(p.filtersJson.status ?? "ALL");
    setStockStatus(p.filtersJson.stockStatus ?? "ALL");
    setCreatedFrom(p.filtersJson.createdFrom ?? "");
    setCreatedTo(p.filtersJson.createdTo ?? "");
    setSortBy(p.sortBy);
    setSortOrder(p.sortOrder);
    pushToast({ type: "info", title: `Applied preset "${p.name}"` });
  }

  async function deletePreset(id: string) {
    const res = await fetch(`/api/search/presets/${id}`, { method: "DELETE" });
    if (res.ok) {
      setPresets((prev) => prev.filter((p) => p.id !== id));
      pushToast({ type: "info", title: "Deleted preset" });
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createForm,
          openingQty: Number(createForm.openingQty || 0),
          costPrice: Number(createForm.costPrice),
          sellingPrice: Number(createForm.sellingPrice),
          minStockLevel: Number(createForm.minStockLevel),
          reorderQty: Number(createForm.reorderQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Cannot create product", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Product created",
        message: `${data.product.sku} — ${data.product.name}`,
      });
      setShowCreate(false);
      setCreateForm((f) => ({
        ...f,
        sku: "",
        barcode: "",
        name: "",
        description: "",
        openingWarehouseId: "",
        openingQty: "0",
      }));
      await fetchProducts(1);
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create product." });
    } finally {
      setCreating(false);
    }
  }

  function openEditModal(p: ProductRow) {
    setEditing(p);
    setEditForm({
      sku: p.sku,
      barcode: p.barcode ?? "",
      name: p.name,
      description: p.description ?? "",
      categoryId: p.category.id,
      preferredSupplierId: p.preferredSupplier?.id ?? "",
      unit: p.unit,
      costPrice: String(p.costPrice),
      sellingPrice: String(p.sellingPrice),
      minStockLevel: String(p.minStockLevel),
      reorderQty: String(p.reorderQty),
      status: p.status,
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/products/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editForm,
          costPrice: Number(editForm.costPrice),
          sellingPrice: Number(editForm.sellingPrice),
          minStockLevel: Number(editForm.minStockLevel),
          reorderQty: Number(editForm.reorderQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Update failed", message: data.error });
        return;
      }
      pushToast({ type: "success", title: "Product updated", message: data.product.sku });
      setEditing(null);
      await fetchProducts(page);
      if (inspecting?.product.id === editing.id) {
        await openInspect(editing.id);
      }
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to update product." });
    } finally {
      setSavingEdit(false);
    }
  }

  async function openInspect(productId: string) {
    setInspectLoadingId(productId);
    try {
      const res = await fetch(`/api/products/${productId}`);
      if (!res.ok) {
        pushToast({ type: "error", title: "Error", message: "Unable to load product ledger." });
        return;
      }
      const data = await res.json();
      setInspecting({
        product: data.product,
        movements: data.product.stockMovements ?? [],
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Unable to load product details." });
    } finally {
      setInspectLoadingId(null);
    }
  }

  const filterPanelContent = (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--foreground)]">
            Search &amp; Filter Controls
          </h2>
        </div>
        <button
          type="button"
          onClick={resetAllFilters}
          className="rounded px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
        >
          Reset
        </button>
      </div>

      <div className="space-y-2.5 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
            Category
          </label>
          <select
            aria-label="Filter by category"
            value={categoryId}
            onChange={(e) => {
              setPage(1);
              setCategoryId(e.target.value);
            }}
            className={inputCls}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
            Preferred Supplier
          </label>
          <select
            aria-label="Filter by supplier"
            value={supplierId}
            onChange={(e) => {
              setPage(1);
              setSupplierId(e.target.value);
            }}
            className={inputCls}
          >
            <option value="">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
            Warehouse
          </label>
          <select
            aria-label="Filter by warehouse"
            value={warehouseId}
            onChange={(e) => {
              setPage(1);
              setWarehouseId(e.target.value);
            }}
            className={inputCls}
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
              Stock State
            </label>
            <select
              aria-label="Filter by stock status"
              value={stockStatus}
              onChange={(e) => {
                setPage(1);
                setStockStatus(e.target.value);
              }}
              className={inputCls}
            >
              <option value="ALL">All Levels</option>
              <option value="IN_STOCK">In Stock</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
              Lifecycle
            </label>
            <select
              aria-label="Filter by lifecycle status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className={inputCls}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="DISCONTINUED">Discontinued</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
            Created Date Range
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="Created from date"
              value={createdFrom}
              onChange={(e) => {
                setPage(1);
                setCreatedFrom(e.target.value);
              }}
              className={inputCls}
            />
            <input
              type="date"
              aria-label="Created to date"
              value={createdTo}
              onChange={(e) => {
                setPage(1);
                setCreatedTo(e.target.value);
              }}
              className={inputCls}
            />
          </div>
        </div>

        <div className="border-t border-[var(--border)] pt-2.5">
          <label className="mb-1 block text-[11px] font-medium text-[var(--muted-foreground)]">
            Sort Results By
          </label>
          <div className="flex gap-2">
            <select
              aria-label="Sort field"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className={inputCls}
            >
              <option value="createdAt">Created Date</option>
              <option value="updatedAt">Updated Date</option>
              <option value="name">Product Name</option>
              <option value="quantity">On-Hand Quantity</option>
              <option value="costPrice">WAC / Cost Price</option>
              <option value="sellingPrice">Selling Price</option>
            </select>
            <button
              type="button"
              onClick={() => setSortOrder((o) => (o === "asc" ? "desc" : "asc"))}
              className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              {sortOrder === "asc" ? "ASC ↑" : "DESC ↓"}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 pt-1 text-[11px] text-[var(--muted-foreground)]">
          <input
            type="checkbox"
            checked={includePlan}
            onChange={(e) => setIncludePlan(e.target.checked)}
            className="rounded border-[var(--border)] accent-[var(--primary)]"
          />
          <span>Include PostgreSQL EXPLAIN Plan</span>
        </label>
      </div>
    </div>
  );

  const mainCatalogContent = (
    <div className="space-y-4">
      {/* Keyword Search & Telemetry Bar */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
              placeholder="Search name, SKU, or barcode..."
              className="w-full rounded-md border border-[var(--border)] bg-[var(--input)] py-2 pl-9 pr-3 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
            <Timer className="h-3.5 w-3.5 text-[var(--foreground)]" />
            <span>
              <strong className="text-[var(--foreground)]">{total}</strong> matching
              {timing && (
                <>
                  {" "}
                  | DB: <strong className="font-mono text-[var(--foreground)]">{timing.dbMs}ms</strong> | API:{" "}
                  <strong className="font-mono text-[var(--foreground)]">{timing.apiMs}ms</strong> | Client:{" "}
                  <strong className="font-mono text-[var(--foreground)]">{timing.clientMs}ms</strong>
                </>
              )}
            </span>
          </div>
        </div>

        {queryPlan && (
          <div className="mt-3 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 font-mono text-[11px] text-sky-900 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-200">
            EXPLAIN (ANALYZE, BUFFERS): Nodes=[{queryPlan.scanNodes.join(" -> ")}] | Indexes=[
            {queryPlan.indexNames.length > 0 ? queryPlan.indexNames.join(", ") : "Seq Scan"}] |
            Exec={queryPlan.executionTimeMs.toFixed(2)}ms | Buffers Hit={queryPlan.sharedHitBlocks}{" "}
            Read={queryPlan.sharedReadBlocks}
          </div>
        )}
      </div>

      {/* Saved Search Presets (PROPOSED 5th Q13 Feature — DEC-11 / EXT-01) */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Bookmark className="h-4 w-4 text-amber-500" />
            <span className="text-xs font-semibold text-[var(--foreground)]">
              Saved Search Presets
            </span>
            <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
              PROPOSED 5th Q13 Feature (Awaiting Instructor Confirmation)
            </span>
          </div>

          <form onSubmit={handleSavePreset} className="flex items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Preset name (e.g. Low Stock Elec)"
              className="rounded-md border border-[var(--border)] bg-[var(--input)] px-2.5 py-1 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]"
            />
            <LoadingButton
              type="submit"
              loading={savingPreset}
              loadingText="Saving..."
              className="rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              Save Current Filter
            </LoadingButton>
          </form>
        </div>

        {presets.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {presets.map((p) => (
              <div
                key={p.id}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1 text-xs"
              >
                <button
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="font-medium text-[var(--foreground)] hover:underline"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => void deletePreset(p.id)}
                  aria-label={`Delete preset ${p.name}`}
                  className="ml-1 text-[var(--muted-foreground)] hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {fetchError && (
        <InlineErrorState
          title="Product search failed"
          message={fetchError}
          onRetry={() => void fetchProducts(page)}
        />
      )}

      {/* Product Table with Skeleton Loading & Empty States */}
      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : !fetchError && products.length === 0 ? (
        <EmptyState
          title="No products match your search criteria"
          description="Try broadening your SKU/name query, date range, or stock status filter."
          action={
            <button
              type="button"
              onClick={resetAllFilters}
              className="rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              Clear All Filters
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">SKU / Barcode</th>
                  <th className="px-4 py-2.5 font-medium">Product &amp; Category</th>
                  <th className="px-4 py-2.5 font-medium">WAC / Selling</th>
                  <th className="px-4 py-2.5 font-medium">On-Hand (Min)</th>
                  <th className="px-4 py-2.5 font-medium">Valuation</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {products.map((p) => {
                  const isSelected = inspecting?.product.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors ${
                        isSelected ? "bg-[var(--accent)]" : "hover:bg-[var(--accent)]/60"
                      }`}
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-semibold text-[var(--foreground)]">
                          {p.sku}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                          {p.barcode ?? "No barcode"}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-[var(--foreground)]">{p.name}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                          {p.category.name}
                          {p.preferredSupplier ? ` • ${p.preferredSupplier.name}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top font-mono">
                        <div className="text-[var(--foreground)]">
                          {currencySymbol}
                          {p.weightedAvgCost.toLocaleString("en-IN", {
                            maximumFractionDigits: 2,
                          })}{" "}
                          <span className="text-[10px] text-[var(--muted-foreground)]">WAC</span>
                        </div>
                        <div className="text-[var(--muted-foreground)]">
                          {currencySymbol}
                          {p.sellingPrice.toLocaleString("en-IN")} / {p.unit}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="font-semibold text-[var(--foreground)]">
                            {p.totalOnHand}
                          </span>
                          <span className="text-[var(--muted-foreground)]">
                            (min {p.minStockLevel})
                          </span>
                          {p.stockState === "LOW_STOCK" && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3" /> Low
                            </span>
                          )}
                          {p.stockState === "OUT_OF_STOCK" && (
                            <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
                              Out
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.stockBalances.map((b) => (
                            <span
                              key={b.warehouseId}
                              className="rounded border border-[var(--border)] bg-[var(--secondary)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]"
                            >
                              {b.warehouse.code}: {b.quantityOnHand}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top font-mono font-medium text-[var(--foreground)]">
                        {currencySymbol}
                        {p.totalValuation.toLocaleString("en-IN", {
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                            p.status === "ACTIVE"
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]"
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <LoadingButton
                            type="button"
                            loading={inspectLoadingId === p.id}
                            loadingText="..."
                            onClick={() => void openInspect(p.id)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--secondary)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Ledger</span>
                          </LoadingButton>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-transparent px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-3 text-xs">
            <span className="text-[var(--muted-foreground)]">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-[var(--border)] px-3 py-1 text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-[var(--border)] px-3 py-1 text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const inspectorPanelContent = inspecting ? (
    <div className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[var(--foreground)]">
              {inspecting.product.sku}
            </span>
            <span className="rounded border border-[var(--border)] bg-[var(--secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
              {inspecting.product.status}
            </span>
          </div>
          <h2 className="mt-1 truncate text-sm font-semibold text-[var(--foreground)]">
            {inspecting.product.name}
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
            {inspecting.product.category.name}
            {inspecting.product.preferredSupplier
              ? ` • ${inspecting.product.preferredSupplier.name}`
              : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canWrite && (
            <button
              type="button"
              onClick={() => openEditModal(inspecting.product)}
              className="rounded border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
            >
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => setInspecting(null)}
            aria-label="Close product inspector"
            className="rounded border border-[var(--border)] p-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-2.5">
          <p className="text-[10px] text-[var(--muted-foreground)]">Total On-Hand</p>
          <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--foreground)]">
            {inspecting.product.totalOnHand} {inspecting.product.unit}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-2.5">
          <p className="text-[10px] text-[var(--muted-foreground)]">Global WAC</p>
          <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--foreground)]">
            {currencySymbol}
            {inspecting.product.weightedAvgCost.toLocaleString("en-IN", {
              maximumFractionDigits: 2,
            })}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-2.5">
          <p className="text-[10px] text-[var(--muted-foreground)]">Min / Reorder</p>
          <p className="mt-0.5 font-mono text-xs font-medium text-[var(--foreground)]">
            {inspecting.product.minStockLevel} / +{inspecting.product.reorderQty}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-2.5">
          <p className="text-[10px] text-[var(--muted-foreground)]">Barcode</p>
          <p className="mt-0.5 truncate font-mono text-xs text-[var(--foreground)]">
            {inspecting.product.barcode ?? "—"}
          </p>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold text-[var(--foreground)]">
          Recent Stock Movements ({inspecting.movements.length})
        </h3>
        <div className="max-h-[380px] overflow-auto rounded-md border border-[var(--border)]">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="sticky top-0 border-b border-[var(--border)] bg-[var(--secondary)] text-[var(--muted-foreground)]">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">Type</th>
                <th className="px-2.5 py-1.5 font-medium">WH</th>
                <th className="px-2.5 py-1.5 font-medium">Delta</th>
                <th className="px-2.5 py-1.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {inspecting.movements.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-[var(--muted-foreground)]">
                    No movements recorded yet.
                  </td>
                </tr>
              ) : (
                inspecting.movements.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--accent)]/60">
                    <td className="px-2.5 py-2">
                      <div className="font-mono font-medium text-[var(--foreground)]">{m.type}</div>
                      <div className="truncate font-mono text-[10px] text-[var(--muted-foreground)]">
                        {m.referenceCode}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[var(--muted-foreground)]">
                      {m.warehouse.code}
                    </td>
                    <td
                      className={`px-2.5 py-2 font-mono font-semibold ${
                        m.quantityDelta > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : m.quantityDelta < 0
                            ? "text-rose-500"
                            : "text-amber-500"
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[var(--foreground)]">
                      {m.previousStock} → {m.resultingStock}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div>
          <h1 className="text-lg font-semibold text-[var(--foreground)]">
            Product Catalog &amp; Q13 Advanced Search
          </h1>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            PostgreSQL-optimized multi-filter retrieval, date ranges, bi-directional DB sorting, and
            resizable filter &amp; product ledger panels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
          >
            <PanelLeft className="h-3.5 w-3.5" />
            <span>{filtersOpen ? "Hide Filters" : "Show Filters"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (inspecting) {
                setInspecting(null);
              } else if (products[0]) {
                void openInspect(products[0].id);
              }
            }}
            disabled={!inspecting && products.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50"
          >
            <PanelRight className="h-3.5 w-3.5" />
            <span>{inspecting ? "Close Details" : "Inspect Selected"}</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-3.5 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span>New Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Desktop Resizable 2/3-Pane Layout vs Mobile Stacked View */}
      {isDesktop ? (
        <ResizablePanelGroup
          key={`desktop-${filtersOpen ? "f1" : "f0"}-${inspecting ? "i1" : "i0"}`}
          orientation="horizontal"
          className="items-start"
        >
          {filtersOpen && (
            <>
              <ResizablePanel
                id="products-filters"
                defaultSize="24%"
                minSize="18%"
                maxSize="35%"
                className="pr-2.5"
              >
                {filterPanelContent}
              </ResizablePanel>
              <ResizableHandle withHandle aria-label="Resize search filters panel" />
            </>
          )}

          <ResizablePanel
            id="products-catalog"
            defaultSize={
              filtersOpen && inspecting
                ? "46%"
                : filtersOpen
                  ? "76%"
                  : inspecting
                    ? "66%"
                    : "100%"
            }
            minSize="36%"
            className={filtersOpen || inspecting ? "px-2" : ""}
          >
            {mainCatalogContent}
          </ResizablePanel>

          {inspecting && inspectorPanelContent && (
            <>
              <ResizableHandle withHandle aria-label="Resize product inspector panel" />
              <ResizablePanel
                id="products-inspector"
                defaultSize="30%"
                minSize="24%"
                maxSize="44%"
                className="pl-2.5"
              >
                {inspectorPanelContent}
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      ) : (
        <div className="space-y-4">
          {filtersOpen && filterPanelContent}
          {mainCatalogContent}
          {inspecting && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
              <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto">
                {inspectorPanelContent}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Product Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleCreateProduct}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl"
          >
            <h2 className="text-base font-semibold text-[var(--foreground)]">Create New Product</h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Opening stock is optional (DEC-19). Once created, stock quantity cannot be edited
              from the product master form.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">SKU *</label>
                <input
                  type="text"
                  required
                  value={createForm.sku}
                  onChange={(e) => setCreateForm({ ...createForm, sku: e.target.value })}
                  placeholder="EL-SENS-500"
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Barcode (Optional)
                </label>
                <input
                  type="text"
                  value={createForm.barcode}
                  onChange={(e) => setCreateForm({ ...createForm, barcode: e.target.value })}
                  placeholder="8901234567890"
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Category *
                </label>
                <select
                  required
                  value={createForm.categoryId}
                  onChange={(e) => setCreateForm({ ...createForm, categoryId: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Preferred Active Supplier
                </label>
                <select
                  value={createForm.preferredSupplierId}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, preferredSupplierId: e.target.value })
                  }
                  className={`mt-1 ${inputCls}`}
                >
                  <option value="">None selected</option>
                  {activeSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">Unit</label>
                <select
                  value={createForm.unit}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, unit: e.target.value as ProductUnit })
                  }
                  className={`mt-1 ${inputCls}`}
                >
                  <option value="PCS">PCS</option>
                  <option value="KG">KG</option>
                  <option value="BOX">BOX</option>
                  <option value="LTR">LTR</option>
                  <option value="MTR">MTR</option>
                  <option value="SET">SET</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--foreground)]">
                    Cost ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={createForm.costPrice}
                    onChange={(e) => setCreateForm({ ...createForm, costPrice: e.target.value })}
                    className={`mt-1 ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--foreground)]">
                    Selling ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={createForm.sellingPrice}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, sellingPrice: e.target.value })
                    }
                    className={`mt-1 ${inputCls}`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Min Stock Level
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={createForm.minStockLevel}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, minStockLevel: e.target.value })
                  }
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Reorder Qty
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={createForm.reorderQty}
                  onChange={(e) => setCreateForm({ ...createForm, reorderQty: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>

              <div className="rounded-md border border-[var(--border)] bg-[var(--secondary)] p-3 sm:col-span-2">
                <p className="text-xs font-semibold text-[var(--foreground)]">
                  Optional Initial Opening Stock (Writes Immutable OPENING_STOCK Movement)
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[var(--foreground)]">
                      Opening Warehouse
                    </label>
                    <select
                      value={createForm.openingWarehouseId}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, openingWarehouseId: e.target.value })
                      }
                      className={`mt-1 ${inputCls}`}
                    >
                      <option value="">Start with 0 stock</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--foreground)]">
                      Opening Quantity
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={createForm.openingQty}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, openingQty: e.target.value })
                      }
                      className={`mt-1 ${inputCls}`}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => setShowCreate(false)}
                className="rounded-md border border-[var(--border)] px-4 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={creating}
                loadingText="Creating Product..."
                className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Create Product
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {/* Edit Product Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl"
          >
            <h2 className="text-base font-semibold text-[var(--foreground)]">
              Edit Product Master — {editing.sku}
            </h2>
            <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                Stock quantity ({editing.totalOnHand} {editing.unit}) is locked. Use Inventory
                Operations or GRN to adjust balances.
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">SKU</label>
                <input
                  type="text"
                  required
                  value={editForm.sku}
                  onChange={(e) => setEditForm({ ...editForm, sku: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Barcode
                </label>
                <input
                  type="text"
                  value={editForm.barcode}
                  onChange={(e) => setEditForm({ ...editForm, barcode: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Product Name
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Lifecycle Status
                </label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as ProductStatus })
                  }
                  className={`mt-1 ${inputCls}`}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  {(canDelete || editing.status === "INACTIVE") && (
                    <option value="INACTIVE" disabled={!canDelete}>
                      INACTIVE (Blocks new issues)
                    </option>
                  )}
                  {(canDelete || editing.status === "DISCONTINUED") && (
                    <option value="DISCONTINUED" disabled={!canDelete}>
                      DISCONTINUED (Preserves history)
                    </option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Preferred Active Supplier
                </label>
                <select
                  value={editForm.preferredSupplierId}
                  onChange={(e) =>
                    setEditForm({ ...editForm, preferredSupplierId: e.target.value })
                  }
                  className={`mt-1 ${inputCls}`}
                >
                  <option value="">None</option>
                  {activeSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Selling Price ({currencySymbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={editForm.sellingPrice}
                  onChange={(e) => setEditForm({ ...editForm, sellingPrice: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--foreground)]">
                  Min Stock Level
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editForm.minStockLevel}
                  onChange={(e) => setEditForm({ ...editForm, minStockLevel: e.target.value })}
                  className={`mt-1 ${inputCls}`}
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditing(null)}
                className="rounded-md border border-[var(--border)] px-4 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-50"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={savingEdit}
                loadingText="Saving..."
                className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Save Master Details
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
