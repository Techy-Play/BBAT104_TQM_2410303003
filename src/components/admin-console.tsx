"use client";

import type { Role } from "@prisma/client";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileSearch,
  KeyRound,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { RolePermissionBuilder, type RoleRecord } from "@/components/role-permission-builder";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { ROLE_META } from "@/lib/rbac";

export interface AdminUserRow {
  id: string;
  email: string;
  username: string | null;
  name: string;
  department: string | null;
  role: Role;
  customRoleId: string | null;
  supplierId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  tokenVersion: number;
  lastLoginAt: string | null;
  createdAt: string;
  customRole?: { id: string; name: string; code: string; isActive: boolean } | null;
  supplier?: { id: string; name: string; code: string } | null;
}

export interface SupplierRefRow {
  id: string;
  name: string;
  code: string;
}

export interface SystemSettingRow {
  currencyCode: string;
  currencySymbol: string;
  adjustmentQtyThreshold: number;
  adjustmentValueThreshold: number;
  issueQtyThreshold: number;
  issueValueThreshold: number;
}

export interface AuditLogRow {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  ipAddress?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  createdAt: string;
  actor: {
    name: string;
    email: string;
    role: Role;
  } | null;
}

interface AdminConsoleProps {
  currentUserId: string;
  initialUsers: AdminUserRow[];
  initialRoles: RoleRecord[];
  initialSuppliers: SupplierRefRow[];
  initialSettings: SystemSettingRow;
  initialLogs: AuditLogRow[];
  initialAuditTotal?: number;
  capabilities: {
    canManageUsers: boolean;
    canManageRoles: boolean;
    canManageSettings: boolean;
    canViewAudit: boolean;
    canExportAudit?: boolean;
  };
}

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const symbols = "@#$!";
  let out = "";
  for (let i = 0; i < 10; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${out}${symbols[Math.floor(Math.random() * symbols.length)]}9`;
}

export function AdminConsole({
  currentUserId,
  initialUsers,
  initialRoles,
  initialSuppliers,
  initialSettings,
  initialLogs,
  initialAuditTotal,
  capabilities,
}: AdminConsoleProps) {
  const { pushToast } = useAppUi();

  const defaultTab = capabilities.canManageUsers
    ? "users"
    : capabilities.canManageRoles
      ? "roles"
      : capabilities.canViewAudit
        ? "audit"
        : "settings";

  const [activeTab, setActiveTab] = useState<"users" | "roles" | "settings" | "audit">(defaultTab);
  const [users, setUsers] = useState<AdminUserRow[]>(initialUsers);
  const [roles, setRoles] = useState<RoleRecord[]>(initialRoles);
  const [settings, setSettings] = useState<SystemSettingRow>(initialSettings);
  const [logs, setLogs] = useState<AuditLogRow[]>(initialLogs);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // User search & filter
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("ALL");
  const [auditEntityFilter, setAuditEntityFilter] = useState("ALL");
  const [auditDateFrom, setAuditDateFrom] = useState("");
  const [auditDateTo, setAuditDateTo] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(initialAuditTotal ?? initialLogs.length);
  const [auditTotalPages, setAuditTotalPages] = useState(
    Math.max(1, Math.ceil((initialAuditTotal ?? initialLogs.length) / 25)),
  );
  const [auditActionFacets, setAuditActionFacets] = useState<string[]>([]);
  const [auditEntityFacets, setAuditEntityFacets] = useState<string[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [diffLog, setDiffLog] = useState<AuditLogRow | null>(null);

  // Create User form state
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newCustomRoleId, setNewCustomRoleId] = useState<string>(
    initialRoles.find((r) => r.code === "STOREKEEPER")?.id ?? initialRoles[0]?.id ?? "",
  );
  const [newSupplierId, setNewSupplierId] = useState<string>("");
  const [newIsActive, setNewIsActive] = useState(true);
  const [newMustChangePassword, setNewMustChangePassword] = useState(true);
  const [creatingUser, setCreatingUser] = useState(false);

  // Edit User inline panel
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editCustomRoleId, setEditCustomRoleId] = useState("");
  const [editSupplierId, setEditSupplierId] = useState("");
  const [editMustChangePw, setEditMustChangePw] = useState(false);
  const [editNewPassword, setEditNewPassword] = useState("");
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  const selectedCreateRoleObj = useMemo(
    () => roles.find((r) => r.id === newCustomRoleId),
    [roles, newCustomRoleId],
  );
  const selectedEditRoleObj = useMemo(
    () => roles.find((r) => r.id === editCustomRoleId),
    [roles, editCustomRoleId],
  );

  function buildAuditQueryParams(overrides?: {
    page?: number;
    q?: string;
    action?: string;
    entityType?: string;
    dateFrom?: string;
    dateTo?: string;
    format?: "csv" | "pdf";
  }) {
    const params = new URLSearchParams();
    const pageVal = overrides?.page ?? auditPage;
    const qVal = overrides?.q ?? auditSearch;
    const actionVal = overrides?.action ?? auditActionFilter;
    const entityVal = overrides?.entityType ?? auditEntityFilter;
    const fromVal = overrides?.dateFrom ?? auditDateFrom;
    const toVal = overrides?.dateTo ?? auditDateTo;

    if (!overrides?.format) {
      params.set("page", String(pageVal));
      params.set("pageSize", "25");
    } else {
      params.set("format", overrides.format);
    }
    if (qVal.trim()) params.set("q", qVal.trim());
    if (actionVal && actionVal !== "ALL") params.set("action", actionVal);
    if (entityVal && entityVal !== "ALL") params.set("entityType", entityVal);
    if (fromVal) params.set("dateFrom", fromVal);
    if (toVal) params.set("dateTo", toVal);
    return params.toString();
  }

  async function fetchAuditLogs(overrides?: {
    page?: number;
    q?: string;
    action?: string;
    entityType?: string;
    dateFrom?: string;
    dateTo?: string;
  }) {
    if (!capabilities.canViewAudit) return;
    setLoadingAudit(true);
    try {
      const qs = buildAuditQueryParams(overrides);
      const res = await fetch(`/api/admin/audit-logs?${qs}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs);
        if (data.pagination) {
          setAuditPage(data.pagination.page);
          setAuditTotal(data.pagination.total);
          setAuditTotalPages(data.pagination.totalPages);
        }
        if (data.facets) {
          setAuditActionFacets(data.facets.actions ?? []);
          setAuditEntityFacets(data.facets.entityTypes ?? []);
        }
      }
    } finally {
      setLoadingAudit(false);
    }
  }

  async function refreshAuditLogs() {
    await fetchAuditLogs({ page: 1 });
  }

  useEffect(() => {
    if (activeTab === "audit" && capabilities.canViewAudit && auditActionFacets.length === 0) {
      void fetchAuditLogs({ page: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, capabilities.canViewAudit]);

  async function refreshRoles() {
    if (!capabilities.canManageRoles && !capabilities.canManageUsers) return;
    const res = await fetch("/api/admin/roles");
    if (res.ok) {
      const data = await res.json();
      setRoles(data.roles);
    }
  }

  async function handleCreateUser(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          username: newUsername.trim() || undefined,
          department: newDepartment.trim() || undefined,
          password: newPassword,
          customRoleId: newCustomRoleId || undefined,
          supplierId:
            selectedCreateRoleObj?.code === "SUPPLIER" && newSupplierId
              ? newSupplierId
              : null,
          isActive: newIsActive,
          mustChangePassword: newMustChangePassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Could not create user", message: data.error });
        return;
      }
      setUsers((prev) => [...prev, data.user]);
      setNewName("");
      setNewEmail("");
      setNewUsername("");
      setNewDepartment("");
      setNewPassword("");
      setNewSupplierId("");
      pushToast({ type: "success", title: "User created", message: data.user.email });
      await Promise.all([refreshAuditLogs(), refreshRoles()]);
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create user." });
    } finally {
      setCreatingUser(false);
    }
  }

  function startEditUser(u: AdminUserRow) {
    setEditingUser(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditUsername(u.username ?? "");
    setEditDepartment(u.department ?? "");
    setEditCustomRoleId(
      u.customRoleId ?? roles.find((r) => r.code === u.role)?.id ?? roles[0]?.id ?? "",
    );
    setEditSupplierId(u.supplierId ?? "");
    setEditMustChangePw(u.mustChangePassword);
    setEditNewPassword("");
  }

  async function handleSaveUserEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUserEdit(true);
    try {
      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          email: editEmail,
          username: editUsername.trim() || null,
          department: editDepartment.trim() || null,
          customRoleId: editCustomRoleId || null,
          supplierId:
            selectedEditRoleObj?.code === "SUPPLIER" && editSupplierId
              ? editSupplierId
              : null,
          mustChangePassword: editMustChangePw,
          ...(editNewPassword.trim() ? { newPassword: editNewPassword.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Could not update user", message: data.error });
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === editingUser.id ? { ...u, ...data.user } : u)));
      setEditingUser(null);
      pushToast({ type: "success", title: "User updated", message: data.user.email });
      await Promise.all([refreshAuditLogs(), refreshRoles()]);
    } catch {
      pushToast({ type: "error", title: "Network error", message: "User update failed." });
    } finally {
      setSavingUserEdit(false);
    }
  }

  async function patchUserQuick(
    id: string,
    payload: { customRoleId?: string; isActive?: boolean; revokeSessions?: boolean },
    successTitle: string,
  ) {
    setBusyUserId(id);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Update rejected", message: data.error });
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...data.user } : u)));
      pushToast({ type: "success", title: successTitle, message: data.user.email });
      await Promise.all([refreshAuditLogs(), refreshRoles()]);
    } catch {
      pushToast({ type: "error", title: "Network error", message: "User update failed." });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Invalid settings", message: data.error });
        return;
      }
      setSettings(data.settings);
      pushToast({
        type: "success",
        title: "Thresholds saved",
        message: "Updated global currency and adjustment thresholds.",
      });
      await refreshAuditLogs();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to save settings." });
    } finally {
      setSavingSettings(false);
    }
  }

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === "ACTIVE" && !u.isActive) return false;
      if (statusFilter === "INACTIVE" && u.isActive) return false;
      if (roleFilter !== "ALL") {
        const matchCustom = u.customRoleId === roleFilter || u.role === roleFilter;
        if (!matchCustom) return false;
      }
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.username ?? "").toLowerCase().includes(q) ||
        (u.department ?? "").toLowerCase().includes(q) ||
        (u.customRole?.name ?? u.role).toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter, statusFilter]);

  const auditActionOptions = useMemo(() => {
    if (auditActionFacets.length > 0) return auditActionFacets;
    return Array.from(new Set(logs.map((l) => l.action))).sort();
  }, [auditActionFacets, logs]);

  const auditEntityOptions = useMemo(() => {
    if (auditEntityFacets.length > 0) return auditEntityFacets;
    return Array.from(new Set(logs.map((l) => l.entityType))).sort();
  }, [auditEntityFacets, logs]);

  const activeRolesList = useMemo(() => roles.filter((r) => r.isActive), [roles]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            {capabilities.canManageUsers || capabilities.canManageRoles
              ? "User & Access Management (Dynamic RBAC)"
              : capabilities.canManageSettings
                ? "System Thresholds & Audit Compliance"
                : "Audit Logs & Compliance"}
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
            {capabilities.canManageUsers || capabilities.canManageRoles
              ? "Manage staff & stakeholder accounts, custom roles with module-level permissions, live JWT session revocation, thresholds, and audit trails."
              : "Inspect tamper-resistant security, role change, stock approval, and authorization audit trails."}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-1 dark:border-[#292929] dark:bg-[#1B1B1B]">
          {capabilities.canManageUsers && (
            <button
              type="button"
              onClick={() => setActiveTab("users")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "users"
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-[#111111] dark:text-[#F5F5F5]"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-[#A3A3A3]"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Users ({users.length})
            </button>
          )}
          {(capabilities.canManageRoles || capabilities.canManageUsers) && (
            <button
              type="button"
              onClick={() => setActiveTab("roles")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "roles"
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-[#111111] dark:text-[#F5F5F5]"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-[#A3A3A3]"
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Roles &amp; Permissions ({roles.length})
            </button>
          )}
          {capabilities.canManageSettings && (
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "settings"
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-[#111111] dark:text-[#F5F5F5]"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-[#A3A3A3]"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Thresholds
            </button>
          )}
          {capabilities.canViewAudit && (
            <button
              type="button"
              onClick={() => setActiveTab("audit")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "audit"
                  ? "bg-white text-zinc-900 shadow-sm dark:bg-[#111111] dark:text-[#F5F5F5]"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-[#A3A3A3]"
              }`}
            >
              <FileSearch className="h-3.5 w-3.5" />
              Audit Logs ({auditTotal})
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: USERS MANAGEMENT */}
      {activeTab === "users" && capabilities.canManageUsers && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateUser}
              className="space-y-3 rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[var(--foreground)]" />
                <h2 className="text-sm font-semibold">Create User Account</h2>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Meera Joshi"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="user@stockflow.demo"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Username (for login)
                  </label>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="e.g. meera1"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Assigned Role *
                  </label>
                  <select
                    value={newCustomRoleId}
                    onChange={(e) => setNewCustomRoleId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                  >
                    {activeRolesList.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                    Department
                  </label>
                  <input
                    type="text"
                    value={newDepartment}
                    onChange={(e) => setNewDepartment(e.target.value)}
                    placeholder="e.g. Warehouse Ops"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>

                {selectedCreateRoleObj?.code === "SUPPLIER" && (
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                      Linked Supplier Organization
                    </label>
                    <select
                      value={newSupplierId}
                      onChange={(e) => setNewSupplierId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                    >
                      <option value="">-- Select Supplier --</option>
                      {initialSuppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} ({sup.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                      Initial / Temporary Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateTempPassword())}
                      className="text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-300"
                    >
                      Generate Strong Password
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={newIsActive}
                    onChange={(e) => setNewIsActive(e.target.checked)}
                  />
                  Account Active
                </label>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={newMustChangePassword}
                    onChange={(e) => setNewMustChangePassword(e.target.checked)}
                  />
                  Require Password Reset
                </label>
              </div>

              <LoadingButton
                type="submit"
                loading={creatingUser}
                loadingText="Creating..."
                className="w-full justify-center rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Create User Account</span>
              </LoadingButton>
            </form>

            {/* Right: Edit Selected User or Quick Role Summary */}
            <div className="rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-7 dark:border-[#292929] dark:bg-[#141414]">
              {editingUser ? (
                <form onSubmit={handleSaveUserEdit} className="space-y-4">
                  <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-[#292929]">
                    <div className="flex items-center gap-2">
                      <Edit3 className="h-4 w-4 text-sky-600" />
                      <h2 className="text-sm font-semibold">Edit User: {editingUser.name}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingUser(null)}
                      className="text-xs text-zinc-500 hover:underline"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Username
                      </label>
                      <input
                        type="text"
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Department
                      </label>
                      <input
                        type="text"
                        value={editDepartment}
                        onChange={(e) => setEditDepartment(e.target.value)}
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Assigned Role
                      </label>
                      <select
                        disabled={editingUser.id === currentUserId}
                        value={editCustomRoleId}
                        onChange={(e) => setEditCustomRoleId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60 dark:border-[#292929] dark:bg-[#111111]"
                      >
                        {activeRolesList.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                        Reset Password (Optional)
                      </label>
                      <input
                        type="text"
                        minLength={8}
                        value={editNewPassword}
                        onChange={(e) => setEditNewPassword(e.target.value)}
                        placeholder="Leave blank to keep existing"
                        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-sm dark:border-[#292929] dark:bg-[#111111]"
                      />
                    </div>
                    {selectedEditRoleObj?.code === "SUPPLIER" && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                          Linked Supplier Organization
                        </label>
                        <select
                          value={editSupplierId}
                          onChange={(e) => setEditSupplierId(e.target.value)}
                          className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
                        >
                          <option value="">-- Select Supplier --</option>
                          {initialSuppliers.map((sup) => (
                            <option key={sup.id} value={sup.id}>
                              {sup.name} ({sup.code})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <label className="flex items-center gap-2 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={editMustChangePw}
                        onChange={(e) => setEditMustChangePw(e.target.checked)}
                      />
                      Require password change on next login
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <LoadingButton
                      type="submit"
                      loading={savingUserEdit}
                      loadingText="Saving..."
                      className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                    >
                      Save User Details
                    </LoadingButton>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Active Role Distribution</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("roles")}
                      className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300"
                    >
                      Configure Roles &amp; Permissions &rarr;
                    </button>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {roles.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-md border border-zinc-200 p-3 dark:border-[#292929]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{r.name}</span>
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium dark:bg-[#242424]">
                            {r.userCount} user{r.userCount === 1 ? "" : "s"}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-[11px] text-zinc-500">
                          {r.description || `${r.permissions.length} granted permissions`}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* User Accounts Directory */}
          <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">User Accounts &amp; Session Control</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, username, email, dept..."
                    className="rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-[#292929] dark:bg-[#111111]"
                  />
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  <option value="ALL">All Roles</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active Only</option>
                  <option value="INACTIVE">Inactive Only</option>
                </select>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">User</th>
                    <th className="px-3 py-2.5 font-semibold">Assigned Role</th>
                    <th className="px-3 py-2.5 font-semibold">Status &amp; Activity</th>
                    <th className="px-3 py-2.5 font-semibold">Token Ver.</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUserId;
                    const meta = ROLE_META[u.role] ?? ROLE_META.CUSTOM;
                    return (
                      <tr key={u.id}>
                        <td className="px-3 py-3">
                          <div className="font-medium text-zinc-900 dark:text-[#F5F5F5]">
                            {u.name}{" "}
                            {isSelf && <span className="text-[11px] text-sky-600">(You)</span>}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500">
                            {u.username ? `@${u.username} · ` : ""}
                            {u.email}
                          </div>
                          {(u.department || u.supplier) && (
                            <div className="mt-0.5 text-[10px] text-zinc-500">
                              {u.department ? `Dept: ${u.department}` : ""}
                              {u.supplier ? ` · Vendor: ${u.supplier.name}` : ""}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
                            {u.customRole?.name ?? meta.label}
                          </span>
                          <div className="mt-1">
                            <select
                              disabled={isSelf || busyUserId === u.id}
                              value={
                                u.customRoleId ??
                                roles.find((r) => r.code === u.role)?.id ??
                                ""
                              }
                              onChange={(e) =>
                                patchUserQuick(
                                  u.id,
                                  { customRoleId: e.target.value },
                                  "Role updated & session revoked",
                                )
                              }
                              className="rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] disabled:opacity-50 dark:border-[#292929] dark:bg-[#111111]"
                            >
                              {activeRolesList.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                              u.isActive
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                                : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                            }`}
                          >
                            {u.isActive ? "ACTIVE" : "INACTIVE"}
                          </span>
                          {u.mustChangePassword && (
                            <span className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                              Reset Pending
                            </span>
                          )}
                          <div className="mt-1 text-[10px] text-zinc-500">
                            Created <FormattedDateTime value={u.createdAt} />
                            {u.lastLoginAt && (
                              <>
                                {" "}· Last login <FormattedDateTime value={u.lastLoginAt} />
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono text-zinc-600 dark:text-[#A3A3A3]">
                          v{u.tokenVersion}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditUser(u)}
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
                            >
                              Edit
                            </button>
                            <LoadingButton
                              type="button"
                              disabled={busyUserId === u.id}
                              loading={busyUserId === u.id}
                              loadingText="Revoking..."
                              onClick={() =>
                                patchUserQuick(
                                  u.id,
                                  { revokeSessions: true },
                                  "Sessions revoked",
                                )
                              }
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
                            >
                              <KeyRound className="h-3 w-3" />
                              <span>Revoke</span>
                            </LoadingButton>
                            <LoadingButton
                              type="button"
                              disabled={isSelf || busyUserId === u.id}
                              loading={busyUserId === u.id}
                              loadingText="Updating..."
                              onClick={() =>
                                patchUserQuick(
                                  u.id,
                                  { isActive: !u.isActive },
                                  u.isActive ? "User deactivated" : "User activated",
                                )
                              }
                              className="rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 disabled:opacity-40 dark:border-[#292929] dark:hover:bg-[#242424]"
                            >
                              {u.isActive ? "Deactivate" : "Activate"}
                            </LoadingButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-zinc-500">
                        No user accounts match the current search and filter criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ROLES & PERMISSIONS BUILDER */}
      {activeTab === "roles" && (capabilities.canManageRoles || capabilities.canManageUsers) && (
        <RolePermissionBuilder
          roles={roles}
          canManageRoles={capabilities.canManageRoles}
          onRolesChanged={(nextRoles) => setRoles(nextRoles)}
          onAuditRefresh={refreshAuditLogs}
        />
      )}

      {/* TAB 3: THRESHOLD SETTINGS */}
      {activeTab === "settings" && capabilities.canManageSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-semibold">
              Configurable Currency &amp; Approval Thresholds (DEC-18)
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Currency Code
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={settings.currencyCode}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, currencyCode: e.target.value.toUpperCase() }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Currency Symbol
              </label>
              <input
                type="text"
                required
                maxLength={4}
                value={settings.currencySymbol}
                onChange={(e) => setSettings((s) => ({ ...s, currencySymbol: e.target.value }))}
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Adjustment Qty Threshold
              </label>
              <input
                type="number"
                required
                min={1}
                value={settings.adjustmentQtyThreshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    adjustmentQtyThreshold: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Adjustment Value Threshold ({settings.currencySymbol})
              </label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={settings.adjustmentValueThreshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    adjustmentValueThreshold: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Issue Qty Threshold
              </label>
              <input
                type="number"
                required
                min={1}
                value={settings.issueQtyThreshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    issueQtyThreshold: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Issue Value Threshold ({settings.currencySymbol})
              </label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={settings.issueValueThreshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    issueValueThreshold: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
          </div>

          <LoadingButton
            type="submit"
            loading={savingSettings}
            loadingText="Saving..."
            className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save Threshold Settings</span>
          </LoadingButton>
        </form>
      )}

      {/* TAB 4: SECURITY & AUDIT LOGS */}
      {activeTab === "audit" && capabilities.canViewAudit && (
        <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Security &amp; Audit Trail Explorer (Read-Only)</h2>
              <p className="text-xs text-zinc-500">
                Tamper-resistant event ledger of role changes, user actions, stock approvals, and
                authorization denials.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {capabilities.canExportAudit && (
                <>
                  <a
                    href={`/api/admin/audit-logs?${buildAuditQueryParams({ format: "csv" })}`}
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:text-[#F5F5F5] dark:hover:bg-[#242424]"
                  >
                    <Download className="h-3 w-3" /> Export CSV
                  </a>
                  <a
                    href={`/api/admin/audit-logs?${buildAuditQueryParams({ format: "pdf" })}`}
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:text-[#F5F5F5] dark:hover:bg-[#242424]"
                  >
                    <Download className="h-3 w-3" /> Export PDF
                  </a>
                </>
              )}
              <LoadingButton
                type="button"
                loading={loadingAudit}
                loadingText="Loading..."
                onClick={() => void fetchAuditLogs({ page: auditPage })}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </LoadingButton>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchAuditLogs({ page: 1 });
            }}
            className="grid gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-3 dark:border-[#292929] dark:bg-[#111111] sm:grid-cols-2 lg:grid-cols-12"
          >
            <div className="relative lg:col-span-3">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search action, actor, entity ID, IP, reason..."
                className="w-full rounded border border-zinc-300 bg-white py-1 pl-8 pr-2.5 text-xs dark:border-[#292929] dark:bg-[#141414]"
              />
            </div>
            <select
              value={auditActionFilter}
              onChange={(e) => {
                const val = e.target.value;
                setAuditActionFilter(val);
                void fetchAuditLogs({ page: 1, action: val });
              }}
              aria-label="Filter by action"
              className="w-full rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs dark:border-[#292929] dark:bg-[#141414] lg:col-span-2"
            >
              <option value="ALL">All Actions</option>
              {auditActionOptions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
            <select
              value={auditEntityFilter}
              onChange={(e) => {
                const val = e.target.value;
                setAuditEntityFilter(val);
                void fetchAuditLogs({ page: 1, entityType: val });
              }}
              aria-label="Filter by entity"
              className="w-full rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs dark:border-[#292929] dark:bg-[#141414] lg:col-span-2"
            >
              <option value="ALL">All Entities</option>
              {auditEntityOptions.map((ent) => (
                <option key={ent} value={ent}>
                  {ent}
                </option>
              ))}
            </select>
            <div className="flex min-w-0 items-center gap-1.5 lg:col-span-3">
              <input
                type="date"
                value={auditDateFrom}
                onChange={(e) => setAuditDateFrom(e.target.value)}
                aria-label="Date from"
                className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-[#292929] dark:bg-[#141414]"
              />
              <input
                type="date"
                value={auditDateTo}
                onChange={(e) => setAuditDateTo(e.target.value)}
                aria-label="Date to"
                className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-[#292929] dark:bg-[#141414]"
              />
            </div>
            <div className="flex items-center gap-1.5 lg:col-span-2">
              <button
                type="submit"
                className="flex-1 rounded bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-[#F5F5F5] dark:text-[#090909]"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditSearch("");
                  setAuditActionFilter("ALL");
                  setAuditEntityFilter("ALL");
                  setAuditDateFrom("");
                  setAuditDateTo("");
                  void fetchAuditLogs({
                    page: 1,
                    q: "",
                    action: "ALL",
                    entityType: "ALL",
                    dateFrom: "",
                    dateTo: "",
                  });
                }}
                className="rounded border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
              >
                Reset
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Timestamp</th>
                  <th className="px-3 py-2 font-semibold">Action</th>
                  <th className="px-3 py-2 font-semibold">Entity</th>
                  <th className="px-3 py-2 font-semibold">Actor &amp; IP</th>
                  <th className="px-3 py-2 font-semibold">Detail / Reason</th>
                  <th className="px-3 py-2 text-right font-semibold">Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-zinc-500">
                      No audit events matched the selected filters.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const hasSnapshot =
                      log.beforeJson !== null && log.beforeJson !== undefined
                        ? true
                        : log.afterJson !== null && log.afterJson !== undefined;
                    return (
                      <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-[#1B1B1B]">
                        <td className="whitespace-nowrap px-3 py-2 text-zinc-500">
                          <FormattedDateTime value={log.createdAt} />
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                              log.action === "AUTH_DENIED"
                                ? "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                                : "bg-zinc-100 text-zinc-700 dark:bg-[#242424] dark:text-[#D4D4D4]"
                            }`}
                          >
                            {log.action}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-zinc-600 dark:text-[#A3A3A3]">
                          <div>{log.entityType}</div>
                          <div className="max-w-[140px] truncate text-[10px] text-zinc-400">
                            {log.entityId}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-zinc-700 dark:text-[#D4D4D4]">
                          <div>{log.actor ? `${log.actor.name} (${log.actor.role})` : "System"}</div>
                          {log.ipAddress && (
                            <div className="font-mono text-[10px] text-zinc-400">
                              IP: {log.ipAddress}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-zinc-600 dark:text-[#A3A3A3]">
                          {log.reason ?? `${log.entityType}:${log.entityId}`}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {hasSnapshot ? (
                            <button
                              type="button"
                              onClick={() => setDiffLog(log)}
                              className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
                            >
                              <Eye className="h-3 w-3" /> Diff
                            </button>
                          ) : (
                            <span className="text-[11px] text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 text-xs text-zinc-500 dark:border-[#292929]">
            <span>
              Showing {logs.length} of {auditTotal} matching audit event(s) — Page {auditPage} of{" "}
              {auditTotalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={loadingAudit || auditPage <= 1}
                onClick={() => void fetchAuditLogs({ page: Math.max(1, auditPage - 1) })}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-[#292929]"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={loadingAudit || auditPage >= auditTotalPages}
                onClick={() =>
                  void fetchAuditLogs({ page: Math.min(auditTotalPages, auditPage + 1) })
                }
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-[#292929]"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {diffLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                  Audit State Diff — {diffLog.action}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {diffLog.entityType} ({diffLog.entityId}) •{" "}
                  <FormattedDateTime value={diffLog.createdAt} />
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDiffLog(null)}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#242424]"
                aria-label="Close diff modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-[#292929] dark:bg-[#111111]">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  Before State
                </div>
                <pre className="max-h-72 overflow-auto font-mono text-[11px] text-zinc-700 dark:text-[#D4D4D4]">
                  {diffLog.beforeJson ? JSON.stringify(diffLog.beforeJson, null, 2) : "— (New record)"}
                </pre>
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-[#292929] dark:bg-[#111111]">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  After State
                </div>
                <pre className="max-h-72 overflow-auto font-mono text-[11px] text-zinc-700 dark:text-[#D4D4D4]">
                  {diffLog.afterJson ? JSON.stringify(diffLog.afterJson, null, 2) : "—"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
