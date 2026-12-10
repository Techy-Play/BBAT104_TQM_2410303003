"use client";

import type { ProductStatus, ProductUnit, Role } from "@prisma/client";
import {
  AlertTriangle,
  Eye,
  Lock,
  Pencil,
  Plus,
  Search,
  Timer,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";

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
  currencySymbol: string;
  categories: OptionItem[];
  suppliers: OptionItem[];
  warehouses: OptionItem[];
  initialProducts: ProductRow[];
  initialTotal: number;
}

export function ProductsWorkspace({
  userRole,
  currencySymbol,
  categories,
  suppliers,
  warehouses,
  initialProducts,
  initialTotal,
}: ProductsWorkspaceProps) {
  const { pushToast } = useAppUi();
  const canWrite = userRole === "ADMIN" || userRole === "INVENTORY_MANAGER";
  const activeSuppliers = suppliers.filter((s) => s.status === "ACTIVE");

  const [products, setProducts] = useState<ProductRow[]>(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);

  // Filters & sorting
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("ALL");
  const [stockStatus, setStockStatus] = useState("ALL");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(Math.max(1, Math.ceil(initialTotal / 20)));
  const [timing, setTiming] = useState<{ dbMs: number; apiMs: number; clientMs: number } | null>(
    null,
  );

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

  // Detail modal
  const [inspecting, setInspecting] = useState<{
    product: ProductRow;
    movements: ProductDetailMovement[];
  } | null>(null);

  const fetchProducts = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      const t0 = performance.now();
      try {
        const params = new URLSearchParams({
          q,
          categoryId,
          supplierId,
          warehouseId,
          status,
          stockStatus,
          sortBy,
          sortOrder,
          page: String(targetPage),
          pageSize: "20",
        });
        const res = await fetch(`/api/products?${params.toString()}`);
        const data = await res.json();
        const clientMs = Number((performance.now() - t0).toFixed(2));
        if (!res.ok) {
          pushToast({ type: "error", title: "Search error", message: data.error });
          return;
        }
        setProducts(data.products);
        setTotal(data.pagination.total);
        setTotalPages(data.pagination.totalPages);
        setTiming({
          dbMs: data.timing.dbMs,
          apiMs: data.timing.apiMs,
          clientMs,
        });
      } catch {
        pushToast({ type: "error", title: "Network error", message: "Failed to load products." });
      } finally {
        setLoading(false);
      }
    },
    [q, categoryId, supplierId, warehouseId, status, stockStatus, sortBy, sortOrder, page, pushToast],
  );

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void fetchProducts(page);
    }, 180);
    return () => window.clearTimeout(handle);
  }, [fetchProducts, page]);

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
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to update product." });
    } finally {
      setSavingEdit(false);
    }
  }

  async function openInspect(productId: string) {
    const res = await fetch(`/api/products/${productId}`);
    if (!res.ok) return;
    const data = await res.json();
    setInspecting({
      product: data.product,
      movements: data.product.stockMovements ?? [],
    });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Product Catalog &amp; Stock Visibility
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Master SKU directory with Global Weighted Average Cost (WAC). Stock quantities are
            immutable after creation and change only via transactional ledger operations.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>New Product</span>
          </button>
        )}
      </div>

      {/* Filters & Sorting Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
              placeholder="Search name, SKU, or barcode..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryId}
            onChange={(e) => {
              setPage(1);
              setCategoryId(e.target.value);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by supplier"
            value={supplierId}
            onChange={(e) => {
              setPage(1);
              setSupplierId(e.target.value);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by warehouse"
            value={warehouseId}
            onChange={(e) => {
              setPage(1);
              setWarehouseId(e.target.value);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by stock status"
            value={stockStatus}
            onChange={(e) => {
              setPage(1);
              setStockStatus(e.target.value);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">All Stock Levels</option>
            <option value="IN_STOCK">In Stock</option>
            <option value="LOW_STOCK">Low Stock</option>
            <option value="OUT_OF_STOCK">Out of Stock</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by lifecycle status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="DISCONTINUED">Discontinued</option>
            </select>

            <span className="text-slate-500">Sort by:</span>
            <select
              aria-label="Sort field"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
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
              className="rounded-md border border-slate-300 px-2.5 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {sortOrder === "asc" ? "ASC ↑" : "DESC ↓"}
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <Timer className="h-3.5 w-3.5 text-blue-600" />
            <span>
              <strong>{total}</strong> matching records
              {timing && (
                <>
                  {" "}
                  | DB: <strong className="font-mono">{timing.dbMs}ms</strong> | API:{" "}
                  <strong className="font-mono">{timing.apiMs}ms</strong> | Client:{" "}
                  <strong className="font-mono">{timing.clientMs}ms</strong>
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Product Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">SKU / Barcode</th>
                <th className="px-4 py-3 font-semibold">Product &amp; Category</th>
                <th className="px-4 py-3 font-semibold">WAC / Selling</th>
                <th className="px-4 py-3 font-semibold">On-Hand (Min)</th>
                <th className="px-4 py-3 font-semibold">Valuation</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading products...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No products match the selected filters.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {p.sku}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {p.barcode ?? "No barcode"}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {p.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {p.category.name}
                        {p.preferredSupplier ? ` • ${p.preferredSupplier.name}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-mono">
                      <div>
                        {currencySymbol}
                        {p.weightedAvgCost.toLocaleString("en-IN", {
                          maximumFractionDigits: 2,
                        })}{" "}
                        <span className="text-[10px] text-slate-400">WAC</span>
                      </div>
                      <div className="text-slate-500">
                        {currencySymbol}
                        {p.sellingPrice.toLocaleString("en-IN")} / {p.unit}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex items-center gap-1.5 font-mono">
                        <span className="font-semibold">{p.totalOnHand}</span>
                        <span className="text-slate-400">(min {p.minStockLevel})</span>
                        {p.stockState === "LOW_STOCK" && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> Low
                          </span>
                        )}
                        {p.stockState === "OUT_OF_STOCK" && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Out
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {p.stockBalances.map((b) => (
                          <span
                            key={b.warehouseId}
                            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {b.warehouse.code}: {b.quantityOnHand}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-mono font-medium">
                      {currencySymbol}
                      {p.totalValuation.toLocaleString("en-IN", {
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          p.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openInspect(p.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-3 w-3" />
                          <span>Ledger</span>
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
          <span className="text-slate-500">
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50 dark:border-slate-700"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-50 dark:border-slate-700"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Create Product Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleCreateProduct}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-base font-semibold">Create New Product</h2>
            <p className="mt-1 text-xs text-slate-500">
              Opening stock is optional (DEC-19). Once created, stock quantity cannot be edited
              from the product master form.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">SKU *</label>
                <input
                  type="text"
                  required
                  value={createForm.sku}
                  onChange={(e) => setCreateForm({ ...createForm, sku: e.target.value })}
                  placeholder="EL-SENS-500"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Barcode (Optional)</label>
                <input
                  type="text"
                  value={createForm.barcode}
                  onChange={(e) => setCreateForm({ ...createForm, barcode: e.target.value })}
                  placeholder="8901234567890"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Product Name *</label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Category *</label>
                <select
                  required
                  value={createForm.categoryId}
                  onChange={(e) => setCreateForm({ ...createForm, categoryId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Preferred Active Supplier</label>
                <select
                  value={createForm.preferredSupplierId}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, preferredSupplierId: e.target.value })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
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
                <label className="block text-xs font-medium">Unit</label>
                <select
                  value={createForm.unit}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, unit: e.target.value as ProductUnit })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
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
                  <label className="block text-xs font-medium">Cost ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={createForm.costPrice}
                    onChange={(e) => setCreateForm({ ...createForm, costPrice: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Selling ({currencySymbol})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={createForm.sellingPrice}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, sellingPrice: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Min Stock Level</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={createForm.minStockLevel}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, minStockLevel: e.target.value })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Reorder Qty</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={createForm.reorderQty}
                  onChange={(e) => setCreateForm({ ...createForm, reorderQty: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:col-span-2 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-semibold">
                  Optional Initial Opening Stock (Writes Immutable OPENING_STOCK Movement)
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Opening Warehouse</label>
                    <select
                      value={createForm.openingWarehouseId}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, openingWarehouseId: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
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
                    <label className="block text-xs font-medium">Opening Quantity</label>
                    <input
                      type="number"
                      min="0"
                      value={createForm.openingQty}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, openingQty: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {creating ? "Creating..." : "Create Product"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Product Modal (No Stock Field) */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-base font-semibold">Edit Product Master — {editing.sku}</h2>
            <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                Stock quantity ({editing.totalOnHand} {editing.unit}) is locked. Use Inventory
                Operations or GRN to adjust balances.
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">SKU</label>
                <input
                  type="text"
                  required
                  value={editForm.sku}
                  onChange={(e) => setEditForm({ ...editForm, sku: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Barcode</label>
                <input
                  type="text"
                  value={editForm.barcode}
                  onChange={(e) => setEditForm({ ...editForm, barcode: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Product Name</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Lifecycle Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as ProductStatus })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE (Blocks new issues)</option>
                  <option value="DISCONTINUED">DISCONTINUED (Preserves history)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Preferred Active Supplier</label>
                <select
                  value={editForm.preferredSupplierId}
                  onChange={(e) =>
                    setEditForm({ ...editForm, preferredSupplierId: e.target.value })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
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
                <label className="block text-xs font-medium">Selling Price ({currencySymbol})</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={editForm.sellingPrice}
                  onChange={(e) => setEditForm({ ...editForm, sellingPrice: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Min Stock Level</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editForm.minStockLevel}
                  onChange={(e) => setEditForm({ ...editForm, minStockLevel: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {savingEdit ? "Saving..." : "Save Master Details"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Product Ledger Modal */}
      {inspecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold">
                  {inspecting.product.sku} — {inspecting.product.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Total On-Hand: {inspecting.product.totalOnHand} {inspecting.product.unit} | WAC:{" "}
                  {currencySymbol}
                  {inspecting.product.weightedAvgCost}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspecting(null)}
                className="rounded border border-slate-300 px-3 py-1 text-xs dark:border-slate-700"
              >
                Close
              </button>
            </div>

            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Movement</th>
                    <th className="px-3 py-2">Warehouse</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Delta</th>
                    <th className="px-3 py-2">Prev → Result</th>
                    <th className="px-3 py-2">Reference &amp; Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {inspecting.movements.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                        No movements recorded for this product yet.
                      </td>
                    </tr>
                  ) : (
                    inspecting.movements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 font-mono text-[11px]">{m.movementNumber}</td>
                        <td className="px-3 py-2 font-mono">{m.warehouse.code}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{m.type}</td>
                        <td
                          className={`px-3 py-2 font-mono font-semibold ${
                            m.quantityDelta > 0
                              ? "text-emerald-600"
                              : m.quantityDelta < 0
                                ? "text-rose-600"
                                : "text-amber-600"
                          }`}
                        >
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {m.previousStock} → {m.resultingStock}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                          <span className="font-mono text-[11px]">{m.referenceCode}</span> —{" "}
                          {m.reason}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
