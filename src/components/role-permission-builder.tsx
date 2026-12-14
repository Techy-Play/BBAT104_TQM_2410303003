"use client";

import {
  CheckSquare,
  Edit3,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { PERMISSION_CATALOG, type Permission } from "@/lib/rbac";

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  defaultRoute: string;
  permissions: string[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

interface RolePermissionBuilderProps {
  roles: RoleRecord[];
  canManageRoles: boolean;
  onRolesChanged: (nextRoles: RoleRecord[]) => void;
  onAuditRefresh?: () => Promise<void>;
}

const ROUTE_OPTIONS = [
  { value: "/", label: "/ (Operational Dashboard)" },
  { value: "/products", label: "/products (Product Catalog)" },
  { value: "/inventory", label: "/inventory (Inventory & Ledger)" },
  { value: "/purchases", label: "/purchases (Purchasing)" },
  { value: "/receiving", label: "/receiving (Goods Receiving)" },
  { value: "/pos", label: "/pos (POS Billing Terminal)" },
  { value: "/tqm", label: "/tqm (TQM Quality Hub)" },
  { value: "/reports", label: "/reports (Operational Reports)" },
  { value: "/customer", label: "/customer (B2B Customer Portal)" },
  { value: "/supplier", label: "/supplier (Supplier Portal)" },
];

export function RolePermissionBuilder({
  roles,
  canManageRoles,
  onRolesChanged,
  onAuditRefresh,
}: RolePermissionBuilderProps) {
  const { pushToast } = useAppUi();

  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id ?? "");
  const [creatingNew, setCreatingNew] = useState(false);

  const [roleSearch, setRoleSearch] = useState("");
  const [permSearch, setPermSearch] = useState("");

  // Form state for create or edit
  const activeRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null,
    [roles, selectedRoleId],
  );

  const [formName, setFormName] = useState(activeRole?.name ?? "");
  const [formCode, setFormCode] = useState("");
  const [formDesc, setFormDesc] = useState(activeRole?.description ?? "");
  const [formRoute, setFormRoute] = useState(activeRole?.defaultRoute ?? "/");
  const [formActive, setFormActive] = useState(activeRole?.isActive ?? true);
  const [selectedPerms, setSelectedPerms] = useState<Set<string>>(
    new Set(activeRole?.permissions ?? []),
  );
  const [showSummaryConfirm, setShowSummaryConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function loadRoleIntoEditor(role: RoleRecord) {
    setCreatingNew(false);
    setSelectedRoleId(role.id);
    setFormName(role.name);
    setFormCode(role.code);
    setFormDesc(role.description ?? "");
    setFormRoute(role.defaultRoute || "/");
    setFormActive(role.isActive);
    setSelectedPerms(new Set(role.permissions));
    setShowSummaryConfirm(false);
  }

  function startNewCustomRole() {
    setCreatingNew(true);
    setFormName("");
    setFormCode("");
    setFormDesc("");
    setFormRoute("/");
    setFormActive(true);
    setSelectedPerms(new Set(["DASHBOARD_VIEW", "PRODUCT_VIEW"]));
    setShowSummaryConfirm(false);
  }

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q),
    );
  }, [roles, roleSearch]);

  const filteredModules = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    if (!q) return PERMISSION_CATALOG;
    return PERMISSION_CATALOG.map((mod) => ({
      ...mod,
      items: mod.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          item.key.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          mod.module.toLowerCase().includes(q),
      ),
    })).filter((mod) => mod.items.length > 0);
  }, [permSearch]);

  function togglePerm(key: Permission) {
    if (!canManageRoles) return;
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectModuleAll(keys: Permission[]) {
    if (!canManageRoles) return;
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  }

  function clearModuleAll(keys: Permission[]) {
    if (!canManageRoles) return;
    setSelectedPerms((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.delete(k);
      return next;
    });
  }

  async function commitSave() {
    if (!canManageRoles) return;
    setSaving(true);
    try {
      const permArray = Array.from(selectedPerms);
      if (creatingNew) {
        const res = await fetch("/api/admin/roles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName,
            ...(formCode.trim() ? { code: formCode.trim().toUpperCase() } : {}),
            description: formDesc,
            defaultRoute: formRoute,
            permissions: permArray,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          pushToast({ type: "error", title: "Could not create role", message: data.error });
          return;
        }
        const nextRoles = [...roles, data.role];
        onRolesChanged(nextRoles);
        loadRoleIntoEditor(data.role);
        pushToast({
          type: "success",
          title: "Custom role created",
          message: `${data.role.name} (${permArray.length} permissions)`,
        });
      } else if (activeRole) {
        const res = await fetch(`/api/admin/roles/${activeRole.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName,
            description: formDesc,
            defaultRoute: formRoute,
            isActive: formActive,
            permissions: permArray,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          pushToast({ type: "error", title: "Could not update role", message: data.error });
          return;
        }
        const nextRoles = roles.map((r) => (r.id === activeRole.id ? data.role : r));
        onRolesChanged(nextRoles);
        loadRoleIntoEditor(data.role);
        pushToast({
          type: "success",
          title: "Role & permissions saved",
          message:
            activeRole.userCount > 0
              ? `Updated ${data.role.name}; affected user sessions were refreshed.`
              : `Updated ${data.role.name}.`,
        });
      }
      setShowSummaryConfirm(false);
      if (onAuditRefresh) await onAuditRefresh();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to save role." });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRole() {
    if (!activeRole || activeRole.isSystem || !canManageRoles) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/roles/${activeRole.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Delete blocked", message: data.error });
        return;
      }
      const nextRoles = roles.filter((r) => r.id !== activeRole.id);
      onRolesChanged(nextRoles);
      if (nextRoles[0]) loadRoleIntoEditor(nextRoles[0]);
      pushToast({ type: "success", title: "Custom role deleted", message: activeRole.name });
      if (onAuditRefresh) await onAuditRefresh();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not delete role." });
    } finally {
      setDeleting(false);
    }
  }

  const moduleBreakdown = useMemo(() => {
    return PERMISSION_CATALOG.map((mod) => ({
      module: mod.module,
      selected: mod.items.filter((i) => selectedPerms.has(i.key)).map((i) => i.label),
      total: mod.items.length,
    })).filter((m) => m.selected.length > 0);
  }, [selectedPerms]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left column: Role directory */}
      <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 lg:col-span-4 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--foreground)]" />
            <h2 className="text-sm font-semibold">Roles Directory ({roles.length})</h2>
          </div>
          {canManageRoles && (
            <button
              type="button"
              onClick={startNewCustomRole}
              className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Role</span>
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={roleSearch}
            onChange={(e) => setRoleSearch(e.target.value)}
            placeholder="Filter roles..."
            className="w-full rounded-md border border-zinc-200 bg-zinc-50 py-1.5 pl-8 pr-2.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
          />
        </div>

        <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
          {filteredRoles.map((r) => {
            const isSelected = !creatingNew && activeRole?.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => loadRoleIntoEditor(r)}
                className={`w-full rounded-lg border p-3 text-left transition-colors ${
                  isSelected
                    ? "border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-[#1E1E1E]"
                    : "border-zinc-200 hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#1A1A1A]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                      {r.name}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-500">{r.code}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!r.isActive && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                        Inactive
                      </span>
                    )}
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-[#242424] dark:text-[#D4D4D4]">
                      {r.isSystem ? "System" : "Custom"}
                    </span>
                  </div>
                </div>
                {r.description && (
                  <p className="mt-1 line-clamp-2 text-[11px] text-zinc-500 dark:text-[#A3A3A3]">
                    {r.description}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    {r.userCount} user{r.userCount === 1 ? "" : "s"}
                  </span>
                  <span>{r.permissions.length} perms</span>
                </div>
              </button>
            );
          })}
          {filteredRoles.length === 0 && (
            <p className="py-6 text-center text-xs text-zinc-500">No roles match your search.</p>
          )}
        </div>
      </div>

      {/* Right column: Role metadata & Permission Builder */}
      <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-8 dark:border-[#292929] dark:bg-[#141414]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-[#292929]">
          <div>
            <div className="flex items-center gap-2">
              {creatingNew ? (
                <Plus className="h-4 w-4 text-sky-600" />
              ) : (
                <Edit3 className="h-4 w-4 text-[var(--foreground)]" />
              )}
              <h3 className="text-sm font-semibold">
                {creatingNew
                  ? "Create New Custom Role"
                  : activeRole
                    ? `Edit Role: ${activeRole.name}`
                    : "Select a Role"}
              </h3>
            </div>
            {!creatingNew && activeRole && (
              <p className="mt-1 text-[11px] text-zinc-500">
                Code: <span className="font-mono">{activeRole.code}</span> · Assigned Users:{" "}
                <strong>{activeRole.userCount}</strong> · Updated{" "}
                <FormattedDateTime value={activeRole.updatedAt} />
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300">
              {selectedPerms.size} Permissions Selected
            </span>
            {!creatingNew && activeRole && !activeRole.isSystem && activeRole.userCount === 0 && canManageRoles && (
              <LoadingButton
                type="button"
                onClick={handleDeleteRole}
                loading={deleting}
                loadingText="Deleting..."
                className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </LoadingButton>
            )}
          </div>
        </div>

        {/* Role Metadata Inputs */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
              Role Name
            </label>
            <input
              type="text"
              required
              disabled={!canManageRoles}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Department Requester"
              className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:opacity-60 dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>

          {creatingNew ? (
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Role Code (Optional, Auto-Generated)
              </label>
              <input
                type="text"
                disabled={!canManageRoles}
                value={formCode}
                onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                placeholder="e.g. DEPARTMENT_USER"
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm uppercase dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Default Landing Workspace
              </label>
              <select
                disabled={!canManageRoles}
                value={formRoute}
                onChange={(e) => setFormRoute(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60 dark:border-[#292929] dark:bg-[#111111]"
              >
                {ROUTE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
              Description
            </label>
            <input
              type="text"
              disabled={!canManageRoles}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Concise operational scope for this role..."
              className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm disabled:opacity-60 dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>

          {!creatingNew && activeRole && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 sm:col-span-2 dark:border-[#292929] dark:bg-[#1B1B1B]">
              <div className="text-xs">
                <span className="font-medium">Role Status:</span>{" "}
                <span className={formActive ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}>
                  {formActive ? "Active — usable for authentication" : "Inactive"}
                </span>
                {activeRole.userCount > 0 && (
                  <span className="ml-2 text-[11px] text-zinc-500">
                    (Reassign {activeRole.userCount} user(s) before deactivating)
                  </span>
                )}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  disabled={!canManageRoles || activeRole.code === "ADMIN"}
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
            </div>
          )}
        </div>

        {/* Permission Builder Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              placeholder="Search permissions across modules (e.g. products, invoice, audit, transfer)..."
              className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>
          {canManageRoles && (
            <button
              type="button"
              onClick={() => setShowSummaryConfirm((v) => !v)}
              className="rounded-md bg-[var(--primary)] px-4 py-1.5 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
            >
              Review Summary &amp; Save
            </button>
          )}
        </div>

        {/* Pre-save Confirmation Summary */}
        {showSummaryConfirm && canManageRoles && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-4 text-xs dark:border-sky-900 dark:bg-sky-950/30">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sky-900 dark:text-sky-200">
                <ShieldCheck className="h-4 w-4" />
                <span>
                  Permission Summary for &ldquo;{formName || "Untitled Role"}&rdquo; ({selectedPerms.size}{" "}
                  permissions)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSummaryConfirm(false)}
                className="text-[11px] text-zinc-500 hover:underline"
              >
                Hide
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {moduleBreakdown.map((m) => (
                <div
                  key={m.module}
                  className="rounded border border-sky-200/80 bg-white/80 p-2 dark:border-sky-900/50 dark:bg-[#141414]"
                >
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                    {m.module} ({m.selected.length}/{m.total})
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                    {m.selected.join(", ")}
                  </p>
                </div>
              ))}
              {moduleBreakdown.length === 0 && (
                <p className="text-amber-700 dark:text-amber-300 sm:col-span-2">
                  Warning: Zero permissions selected. Users with this role will not access any modules.
                </p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                {!creatingNew && activeRole && activeRole.userCount > 0
                  ? `Saving will refresh active sessions for ${activeRole.userCount} assigned user(s).`
                  : "Permissions are enforced immediately on server APIs and dynamic UI."}
              </span>
              <LoadingButton
                type="button"
                onClick={commitSave}
                loading={saving}
                loadingText="Saving..."
                disabled={!formName.trim()}
                className="rounded-md bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
              >
                {creatingNew ? "Confirm & Create Role" : "Confirm & Save Role"}
              </LoadingButton>
            </div>
          </div>
        )}

        {/* Module-wise Permission Cards */}
        <div className="max-h-[480px] space-y-3 overflow-y-auto pr-1">
          {filteredModules.map((mod) => {
            const moduleKeys = mod.items.map((i) => i.key);
            const selectedInModule = moduleKeys.filter((k) => selectedPerms.has(k)).length;
            return (
              <div
                key={mod.module}
                className="rounded-lg border border-zinc-200 p-3.5 dark:border-[#292929]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-2 dark:border-[#222222]">
                  <div>
                    <h4 className="text-xs font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                      {mod.module}{" "}
                      <span className="ml-1 text-[11px] font-normal text-zinc-500">
                        ({selectedInModule}/{mod.items.length})
                      </span>
                    </h4>
                    <p className="text-[11px] text-zinc-500">{mod.description}</p>
                  </div>
                  {canManageRoles && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => selectModuleAll(moduleKeys)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-200 px-2 py-1 text-[11px] hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#1E1E1E]"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => clearModuleAll(moduleKeys)}
                        className="inline-flex items-center gap-1 rounded border border-zinc-200 px-2 py-1 text-[11px] hover:bg-zinc-50 dark:border-[#292929] dark:hover:bg-[#1E1E1E]"
                      >
                        <Square className="h-3 w-3" />
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {mod.items.map((item) => {
                    const checked = selectedPerms.has(item.key);
                    return (
                      <label
                        key={item.key}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-xs transition-colors ${
                          checked
                            ? "border-zinc-900/30 bg-zinc-50 dark:border-zinc-500/40 dark:bg-[#1B1B1B]"
                            : "border-zinc-200/70 hover:bg-zinc-50/70 dark:border-[#242424] dark:hover:bg-[#181818]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canManageRoles}
                          checked={checked}
                          onChange={() => togglePerm(item.key)}
                          className="mt-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-900 dark:text-[#F5F5F5]">
                            {item.label}
                          </div>
                          <div className="font-mono text-[10px] text-zinc-400">
                            {item.code} ({item.key})
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-[#A3A3A3]">
                            {item.description}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
