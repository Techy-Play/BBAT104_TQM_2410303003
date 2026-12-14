"use client";

import { Building2, CheckCircle2, PauseCircle, Plus, ShieldCheck, Store as StoreIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";

export interface PlatformStoreItem {
  id: string;
  code: string;
  name: string;
  location: string | null;
  status: "ACTIVE" | "SUSPENDED";
  currencySymbol: string;
  createdAt: string;
  admins: Array<{ id: string; name: string; email: string; username: string | null }>;
  openDefectsCount: number;
  counts: {
    users: number;
    warehouses: number;
    products: number;
    purchaseOrders: number;
    posSales: number;
    sellerOrders: number;
  };
}

export interface PlatformAuditItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  createdAt: string;
  actor: { name: string; email: string; role: string } | null;
}

export function PlatformWorkspace({
  initialStores,
  initialAuditLogs,
  canManageStores,
}: {
  initialStores: PlatformStoreItem[];
  initialAuditLogs: PlatformAuditItem[];
  canManageStores: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useAppUi();

  const [stores, setStores] = useState<PlatformStoreItem[]>(initialStores);
  const [auditLogs, setAuditLogs] = useState<PlatformAuditItem[]>(initialAuditLogs);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  async function reloadPlatform() {
    const res = await fetch("/api/platform/stores", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setStores(data.stores ?? []);
      setAuditLogs(data.platformAuditLogs ?? []);
    }
    router.refresh();
  }

  async function handleCreateStore(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/platform/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name,
          location,
          adminName,
          adminEmail,
          adminUsername,
          adminPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Store creation failed", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Store & Admin Provisioned",
        message: `${data.store.code} — ${data.store.name}`,
      });
      setCode("");
      setName("");
      setLocation("");
      setAdminName("");
      setAdminEmail("");
      setAdminUsername("");
      setAdminPassword("");
      await reloadPlatform();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not create store." });
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleStatus(store: PlatformStoreItem) {
    const nextStatus = store.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setTogglingId(store.id);
    try {
      const res = await fetch(`/api/platform/stores/${store.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === "SUSPENDED"
              ? `Suspended ${store.code} via Platform Governance`
              : `Reactivated ${store.code} via Platform Governance`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Update failed", message: data.error });
        return;
      }
      pushToast({
        type: nextStatus === "ACTIVE" ? "success" : "info",
        title: nextStatus === "ACTIVE" ? "Store Reactivated" : "Store Suspended",
        message: `${store.code} is now ${nextStatus}.`,
      });
      await reloadPlatform();
    } finally {
      setTogglingId(null);
    }
  }

  const activeCount = stores.filter((s) => s.status === "ACTIVE").length;
  const totalUsers = stores.reduce((sum, s) => sum + s.counts.users, 0);
  const totalProducts = stores.reduce((sum, s) => sum + s.counts.products, 0);
  const totalOpenDefects = stores.reduce((sum, s) => sum + s.openDefectsCount, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                Platform Governance &amp; Multi-Store Directory
              </h1>
            </div>
            <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
              Platform Super Admin console for creating stores, provisioning isolated Store Admins,
              managing store status, and monitoring platform-wide quality &amp; audit summaries.
            </p>
          </div>
          <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 font-mono text-[11px] font-semibold text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300">
            PLATFORM TIER · SUPER ADMIN
          </span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#292929] dark:bg-[#141414]">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Active Stores
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-[#F5F5F5]">
            {activeCount} / {stores.length}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#292929] dark:bg-[#141414]">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Store Staff Users
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-[#F5F5F5]">
            {totalUsers}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#292929] dark:bg-[#141414]">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Platform Catalog SKUs
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-[#F5F5F5]">
            {totalProducts}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-[#292929] dark:bg-[#141414]">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Open Quality Defects
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
            {totalOpenDefects}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {canManageStores && (
          <form
            onSubmit={handleCreateStore}
            className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4 dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[var(--foreground)]" />
              <h2 className="text-sm font-semibold">Create New Store</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium">Store Code *</label>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="TZ-002"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Store Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Digital World"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium">Store Location</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Haldwani, Uttarakhand"
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div className="border-t border-zinc-200 pt-3 dark:border-[#292929]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Store Administrator Provisioning
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium">Admin Full Name *</label>
              <input
                type="text"
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="Store Admin Name"
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium">Admin Email *</label>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@store.demo"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Username *</label>
                <input
                  type="text"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="dw_admin"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium">Initial Password *</label>
              <input
                type="password"
                required
                minLength={8}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <LoadingButton
              type="submit"
              loading={creating}
              loadingText="Provisioning..."
              className="w-full rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
            >
              Create Store &amp; Store Admin
            </LoadingButton>
          </form>
        )}

        <div
          className={`rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414] ${
            canManageStores ? "lg:col-span-8" : "lg:col-span-12"
          }`}
        >
          <div className="flex items-center gap-2">
            <StoreIcon className="h-4 w-4 text-[var(--foreground)]" />
            <h2 className="text-sm font-semibold">Registered Stores ({stores.length})</h2>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2">Store</th>
                  <th className="px-3 py-2">Store Admin(s)</th>
                  <th className="px-3 py-2">Footprint</th>
                  <th className="px-3 py-2">Status</th>
                  {canManageStores && <th className="px-3 py-2 text-right">Lifecycle</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {stores.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Building2 className="h-3.5 w-3.5 text-zinc-500" />
                        <span>{s.name}</span>
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {s.code} {s.location ? `· ${s.location}` : ""}
                      </div>
                      <div className="mt-0.5 text-[10px] text-zinc-500">
                        <FormattedDateTime value={s.createdAt} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top text-[11px]">
                      {s.admins.length === 0 ? (
                        <span className="text-zinc-400">No active admin</span>
                      ) : (
                        s.admins.map((a) => (
                          <div key={a.id}>
                            <span className="font-medium">{a.name}</span>
                            <div className="font-mono text-[10px] text-zinc-500">
                              {a.email} {a.username ? `(@${a.username})` : ""}
                            </div>
                          </div>
                        ))
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
                      <div>
                        {s.counts.users} users · {s.counts.warehouses} wh · {s.counts.products} SKUs
                      </div>
                      <div>
                        {s.counts.purchaseOrders} POs · {s.counts.posSales} POS ·{" "}
                        {s.counts.sellerOrders} B2B
                      </div>
                      {s.openDefectsCount > 0 && (
                        <div className="text-amber-600 dark:text-amber-400">
                          {s.openDefectsCount} open defects
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          s.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    {canManageStores && (
                      <td className="px-3 py-2.5 text-right align-top">
                        <LoadingButton
                          type="button"
                          loading={togglingId === s.id}
                          loadingText="..."
                          onClick={() => void handleToggleStatus(s)}
                          className={`rounded px-2.5 py-1 text-[11px] font-medium text-white ${
                            s.status === "ACTIVE"
                              ? "bg-rose-600 hover:bg-rose-700"
                              : "bg-emerald-600 hover:bg-emerald-700"
                          }`}
                        >
                          {s.status === "ACTIVE" ? (
                            <>
                              <PauseCircle className="h-3 w-3" /> Suspend
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3 w-3" /> Reactivate
                            </>
                          )}
                        </LoadingButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414]">
        <h2 className="text-sm font-semibold">Platform Governance Audit Trail</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                    No platform governance events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-mono text-[11px] text-zinc-500">
                      <FormattedDateTime value={l.createdAt} />
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold">{l.action}</td>
                    <td className="px-3 py-2 text-[11px]">
                      {l.actor ? `${l.actor.name} (${l.actor.role})` : "System"}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
                      {l.reason ?? "—"}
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
