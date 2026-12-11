"use client";

import type { Role } from "@prisma/client";
import { KeyRound, RefreshCw, Save, ShieldAlert, UserPlus } from "lucide-react";
import { useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { ROLE_META } from "@/lib/rbac";

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  tokenVersion: number;
  createdAt: string;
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
  initialSettings: SystemSettingRow;
  initialLogs: AuditLogRow[];
}

export function AdminConsole({
  currentUserId,
  initialUsers,
  initialSettings,
  initialLogs,
}: AdminConsoleProps) {
  const { pushToast } = useAppUi();

  const [users, setUsers] = useState<AdminUserRow[]>(initialUsers);
  const [settings, setSettings] = useState<SystemSettingRow>(initialSettings);
  const [logs, setLogs] = useState<AuditLogRow[]>(initialLogs);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<Role>("STOREKEEPER");
  const [creatingUser, setCreatingUser] = useState(false);

  async function refreshAuditLogs() {
    const res = await fetch("/api/admin/audit-logs?page=1&pageSize=20");
    if (res.ok) {
      const data = await res.json();
      setLogs(data.logs);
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
          password: newPassword,
          role: newRole,
          isActive: true,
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
      setNewPassword("");
      pushToast({ type: "success", title: "User created", message: data.user.email });
      await refreshAuditLogs();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Failed to create user." });
    } finally {
      setCreatingUser(false);
    }
  }

  async function patchUser(
    id: string,
    payload: { role?: Role; isActive?: boolean; revokeSessions?: boolean },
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
      await refreshAuditLogs();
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

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Administration, RBAC &amp; Governance Settings
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Manage user accounts, role assignments, immediate JWT session revocation
          (tokenVersion), and approval thresholds.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCreateUser}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-semibold">Create User Account</h2>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Meera Joshi"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Email Address
              </label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="user@stockflow.demo"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Initial Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Assigned Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as Role)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="ADMIN">Admin</option>
                  <option value="INVENTORY_MANAGER">Inventory Manager</option>
                  <option value="PURCHASE_MANAGER">Purchase Manager</option>
                  <option value="STOREKEEPER">Storekeeper</option>
                </select>
              </div>
            </div>
          </div>

          <LoadingButton
            type="submit"
            loading={creatingUser}
            loadingText="Creating..."
            className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Create Account</span>
          </LoadingButton>
        </form>

        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-semibold">
              Configurable Currency &amp; Adjustment Thresholds (DEC-18)
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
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
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Currency Symbol
              </label>
              <input
                type="text"
                required
                maxLength={4}
                value={settings.currencySymbol}
                onChange={(e) => setSettings((s) => ({ ...s, currencySymbol: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Quantity Threshold (Units requiring Admin approval above)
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
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Monetary Value Threshold ({settings.currencySymbol})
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
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Issue Quantity Threshold (Units requiring IM/Admin approval)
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
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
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
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <LoadingButton
            type="submit"
            loading={savingSettings}
            loadingText="Saving..."
            className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save Threshold Settings</span>
          </LoadingButton>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold">User Accounts &amp; Session Control</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2.5 font-semibold">User</th>
                <th className="px-3 py-2.5 font-semibold">Role</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 font-semibold">Token Ver.</th>
                <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const meta = ROLE_META[u.role];
                return (
                  <tr key={u.id}>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {u.name} {isSelf && <span className="text-[11px] text-blue-600">(You)</span>}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-3 py-3">
                      <select
                        aria-label={`Role for ${u.email}`}
                        disabled={isSelf || busyUserId === u.id}
                        value={u.role}
                        onChange={(e) =>
                          patchUser(u.id, { role: e.target.value as Role }, "Role updated")
                        }
                        className={`rounded px-2 py-1 text-xs font-medium ${meta.badgeClass} disabled:opacity-60`}
                      >
                        <option value="ADMIN">Admin</option>
                        <option value="INVENTORY_MANAGER">Inventory Manager</option>
                        <option value="PURCHASE_MANAGER">Purchase Manager</option>
                        <option value="STOREKEEPER">Storekeeper</option>
                      </select>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                          u.isActive
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {u.isActive ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono">v{u.tokenVersion}</td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() =>
                            patchUser(
                              u.id,
                              { revokeSessions: true },
                              "Active JWT sessions revoked",
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <KeyRound className="h-3 w-3" />
                          <span>Revoke Sessions</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || busyUserId === u.id}
                          onClick={() =>
                            patchUser(
                              u.id,
                              { isActive: !u.isActive },
                              u.isActive ? "Account deactivated" : "Account reactivated",
                            )
                          }
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          {u.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Recent Security &amp; Audit Trail</h2>
          <button
            type="button"
            onClick={refreshAuditLogs}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 font-semibold">Timestamp</th>
                <th className="px-3 py-2 font-semibold">Action</th>
                <th className="px-3 py-2 font-semibold">Entity</th>
                <th className="px-3 py-2 font-semibold">Actor</th>
                <th className="px-3 py-2 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                    No audit log events recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      <FormattedDateTime value={log.createdAt} />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] font-medium">
                      {log.action}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {log.entityType}
                    </td>
                    <td className="px-3 py-2.5">
                      {log.actor ? `${log.actor.name} (${log.actor.role})` : "System"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {log.reason ?? "—"}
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
