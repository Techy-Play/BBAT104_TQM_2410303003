"use client";

import type { Role, SupplierStatus } from "@prisma/client";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { Building2, Eye, Pencil, Plus, Search } from "lucide-react";
import { useCallback, useState } from "react";
import { useAppUi } from "@/components/providers";
import { LoadingButton } from "@/components/ui/loading";

export interface SupplierRow {
  id: string;
  code: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string | null;
  leadTimeDays: number;
  status: SupplierStatus;
  preferredProductCount: number;
  purchaseOrderCount: number;
  totalOrderValue: number;
  acceptedUnits: number;
  defectiveUnits: number;
  acceptanceRate: number | null;
}

interface SupplierDetailPayload {
  id: string;
  code: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string | null;
  leadTimeDays: number;
  status: SupplierStatus;
  preferredProducts: Array<{
    id: string;
    sku: string;
    name: string;
    status: string;
    costPrice: number;
  }>;
  purchaseOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    totalAmount: number;
    createdAt: string;
  }>;
}

export function SuppliersWorkspace({
  userRole,
  permissions,
  currencySymbol,
  initialSuppliers,
}: {
  userRole: Role;
  permissions?: string[];
  currencySymbol: string;
  initialSuppliers: SupplierRow[];
}) {
  const { pushToast } = useAppUi();
  const canWrite = hasPermission(userRole, PERMISSIONS.SUPPLIER_WRITE, permissions);

  const [suppliers, setSuppliers] = useState<SupplierRow[]>(initialSuppliers);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    code: "",
    name: "",
    contactPerson: "",
    email: "",
    phone: "",
    address: "",
    leadTimeDays: "5",
  });

  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    contactPerson: "",
    email: "",
    phone: "",
    address: "",
    leadTimeDays: "5",
    status: "ACTIVE" as SupplierStatus,
  });

  const [detail, setDetail] = useState<SupplierDetailPayload | null>(null);

  const reloadSuppliers = useCallback(async () => {
    const res = await fetch("/api/suppliers");
    if (res.ok) {
      const data = await res.json();
      setSuppliers(data.suppliers);
    }
  }, []);

  const filtered = suppliers.filter((s) => {
    const matchesStatus = statusFilter === "ALL" || s.status === statusFilter;
    const term = q.trim().toLowerCase();
    const matchesQuery =
      !term ||
      s.code.toLowerCase().includes(term) ||
      s.name.toLowerCase().includes(term) ||
      s.contactPerson.toLowerCase().includes(term);
    return matchesStatus && matchesQuery;
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createForm,
          leadTimeDays: Number(createForm.leadTimeDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Could not register supplier", message: data.error });
        return;
      }
      pushToast({ type: "success", title: "Supplier registered", message: data.supplier.code });
      setShowCreate(false);
      setCreateForm({
        code: "",
        name: "",
        contactPerson: "",
        email: "",
        phone: "",
        address: "",
        leadTimeDays: "5",
      });
      await reloadSuppliers();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to register supplier." });
    } finally {
      setCreating(false);
    }
  }

  function openEdit(s: SupplierRow) {
    setEditing(s);
    setEditForm({
      name: s.name,
      contactPerson: s.contactPerson,
      email: s.email,
      phone: s.phone,
      address: s.address ?? "",
      leadTimeDays: String(s.leadTimeDays),
      status: s.status,
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/suppliers/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editForm,
          leadTimeDays: Number(editForm.leadTimeDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Update failed", message: data.error });
        return;
      }
      pushToast({ type: "success", title: "Supplier updated", message: data.supplier.code });
      setEditing(null);
      await reloadSuppliers();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to update supplier." });
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(id: string) {
    const res = await fetch(`/api/suppliers/${id}`);
    if (res.ok) {
      const data = await res.json();
      setDetail(data.supplier);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            Supplier Management &amp; Quality Performance
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
            Inactive suppliers are preserved for historical PO traceability and blocked from new
            purchase orders.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-3.5 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>Register Supplier</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#292929] dark:bg-[#141414]">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search supplier code, name, or contact..."
            className="w-full rounded-md border border-zinc-300 bg-white py-2 pl-9 pr-3 text-xs dark:border-[#292929] dark:bg-[#111111]"
          />
        </div>
        <select
          aria-label="Filter supplier status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active Only</option>
          <option value="INACTIVE">Inactive Only</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-[#292929] dark:bg-[#141414]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-4 py-3 font-semibold">Supplier</th>
                <th className="px-4 py-3 font-semibold">Contact</th>
                <th className="px-4 py-3 font-semibold">Lead Time</th>
                <th className="px-4 py-3 font-semibold">Products / POs</th>
                <th className="px-4 py-3 font-semibold">GRN Acceptance</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                    No suppliers match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-zinc-50/70 dark:hover:bg-[#242424]">
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                        {s.code}
                      </div>
                      <div className="font-medium text-zinc-800 dark:text-[#F5F5F5]">{s.name}</div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div>{s.contactPerson}</div>
                      <div className="text-[11px] text-zinc-500">
                        {s.email} • {s.phone}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-mono">{s.leadTimeDays} days</td>
                    <td className="px-4 py-3 align-top font-mono">
                      {s.preferredProductCount} SKUs • {s.purchaseOrderCount} POs
                    </td>
                    <td className="px-4 py-3 align-top font-mono">
                      {s.acceptanceRate !== null ? (
                        <span>
                          {s.acceptanceRate}% ({s.acceptedUnits} ok / {s.defectiveUnits} def)
                        </span>
                      ) : (
                        <span className="text-zinc-400">No GRNs yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          s.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-zinc-100 text-zinc-600 dark:bg-[#1B1B1B] dark:text-[#A3A3A3]"
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDetail(s.id)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
                        >
                          <Eye className="h-3 w-3" />
                          <span>History</span>
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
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
      </div>

      {/* Create Supplier Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[var(--foreground)]" />
              <h2 className="text-base font-semibold">Register New Supplier</h2>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Supplier Code *</label>
                <input
                  type="text"
                  required
                  value={createForm.code}
                  onChange={(e) => setCreateForm({ ...createForm, code: e.target.value })}
                  placeholder="SUP-ZENITH"
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Lead Time (Days) *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={createForm.leadTimeDays}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, leadTimeDays: e.target.value })
                  }
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Company Name *</label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Contact Person *</label>
                <input
                  type="text"
                  required
                  value={createForm.contactPerson}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, contactPerson: e.target.value })
                  }
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Phone *</label>
                <input
                  type="text"
                  required
                  value={createForm.phone}
                  onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Email *</label>
                <input
                  type="email"
                  required
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Address</label>
                <input
                  type="text"
                  value={createForm.address}
                  onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-md border border-zinc-300 px-4 py-2 text-xs font-medium dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={creating}
                loadingText="Registering..."
                className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Register Supplier
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {/* Edit Supplier Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <h2 className="text-base font-semibold">Edit Supplier — {editing.code}</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium">Company Name</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Contact Person</label>
                <input
                  type="text"
                  required
                  value={editForm.contactPerson}
                  onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Phone</label>
                <input
                  type="text"
                  required
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Lead Time (Days)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editForm.leadTimeDays}
                  onChange={(e) => setEditForm({ ...editForm, leadTimeDays: e.target.value })}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm({ ...editForm, status: e.target.value as SupplierStatus })
                  }
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2.5 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE (Blocks new POs)</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-md border border-zinc-300 px-4 py-2 text-xs font-medium dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={saving}
                loadingText="Saving..."
                className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                Save Supplier
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {/* Supplier History Modal */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold">
                  {detail.code} — {detail.name}
                </h2>
                <p className="text-xs text-zinc-500">
                  {detail.contactPerson} • {detail.email} • {detail.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded border border-zinc-300 px-3 py-1 text-xs dark:border-[#292929]"
              >
                Close
              </button>
            </div>

            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Linked Preferred Products ({detail.preferredProducts.length})
            </h3>
            <div className="mt-2 divide-y divide-zinc-100 rounded border border-zinc-200 text-xs dark:divide-[#292929] dark:border-[#292929]">
              {detail.preferredProducts.length === 0 ? (
                <p className="p-3 text-zinc-500">No preferred products linked.</p>
              ) : (
                detail.preferredProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-2">
                    <span>
                      <span className="font-mono font-semibold">{p.sku}</span> — {p.name}
                    </span>
                    <span className="font-mono">
                      {currencySymbol}
                      {p.costPrice} ({p.status})
                    </span>
                  </div>
                ))
              )}
            </div>

            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Purchase Order History ({detail.purchaseOrders.length})
            </h3>
            <div className="mt-2 divide-y divide-zinc-100 rounded border border-zinc-200 text-xs dark:divide-[#292929] dark:border-[#292929]">
              {detail.purchaseOrders.length === 0 ? (
                <p className="p-3 text-zinc-500">
                  No purchase orders yet (Procurement module unlocks in Milestone 4).
                </p>
              ) : (
                detail.purchaseOrders.map((po) => (
                  <div key={po.id} className="flex items-center justify-between px-3 py-2">
                    <span className="font-mono font-semibold">{po.poNumber}</span>
                    <span>{po.status}</span>
                    <span className="font-mono">
                      {currencySymbol}
                      {po.totalAmount}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
