import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminConsole } from "@/components/admin-console";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { ensureSystemRolesSynced } from "@/server/rbac-service";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  let actor;
  try {
    actor = await requireAuth(
      [
        PERMISSIONS.ADMIN_USERS_MANAGE,
        PERMISSIONS.ADMIN_ROLES_MANAGE,
        PERMISSIONS.ADMIN_SETTINGS_MANAGE,
        PERMISSIONS.ADMIN_AUDIT_VIEW,
      ],
      { resource: "PAGE /admin" },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/api/auth/session-reset");
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto max-w-xl rounded-lg border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141414]">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            403 — Access Restricted
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-[#A3A3A3]">
            {error.message} This unauthorized access attempt has been recorded in the audit log.
          </p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Return to Workspace Overview
          </Link>
        </div>
      );
    }
    throw error;
  }

  const canManageUsers = actor.permissions.includes(PERMISSIONS.ADMIN_USERS_MANAGE);
  const canManageRoles = actor.permissions.includes(PERMISSIONS.ADMIN_ROLES_MANAGE);
  const canManageSettings = actor.permissions.includes(PERMISSIONS.ADMIN_SETTINGS_MANAGE);
  const canViewAudit = actor.permissions.includes(PERMISSIONS.ADMIN_AUDIT_VIEW);
  const canExportAudit = canViewAudit && actor.permissions.includes(PERMISSIONS.REPORTS_EXPORT);

  if (canManageUsers || canManageRoles) {
    await ensureSystemRolesSynced();
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

  const [users, roles, suppliers, settings, logs, totalAuditLogs] = await Promise.all([
    canManageUsers
      ? prisma.user.findMany({
          where: storeId ? { storeId, role: { not: "SUPER_ADMIN" } } : undefined,
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            email: true,
            username: true,
            name: true,
            department: true,
            role: true,
            customRoleId: true,
            supplierId: true,
            isActive: true,
            mustChangePassword: true,
            tokenVersion: true,
            lastLoginAt: true,
            createdAt: true,
            customRole: { select: { id: true, name: true, code: true, isActive: true } },
            supplier: { select: { id: true, name: true, code: true } },
          },
        })
      : Promise.resolve([]),
    canManageUsers || canManageRoles
      ? prisma.customRole.findMany({
          where: storeId
            ? {
                OR: [
                  { isSystem: true, code: { not: "SUPER_ADMIN" } },
                  { storeId },
                ],
              }
            : undefined,
          orderBy: [{ isSystem: "desc" }, { name: "asc" }],
          select: {
            id: true,
            code: true,
            name: true,
            description: true,
            isSystem: true,
            isActive: true,
            defaultRoute: true,
            createdAt: true,
            updatedAt: true,
            permissions: { select: { permission: true } },
            _count: { select: { users: true } },
          },
        })
      : Promise.resolve([]),
    canManageUsers
      ? prisma.supplier.findMany({
          where: { status: "ACTIVE", ...(storeId ? { storeId } : {}) },
          orderBy: { name: "asc" },
          select: { id: true, name: true, code: true },
        })
      : Promise.resolve([]),
    canManageSettings
      ? prisma.systemSetting.upsert({
          where: { id: storeId ? `STORE_${storeId}` : "GLOBAL" },
          update: {},
          create: {
            id: storeId ? `STORE_${storeId}` : "GLOBAL",
            ...(storeId ? { storeId } : {}),
            currencyCode: "INR",
            currencySymbol: "₹",
            adjustmentQtyThreshold: 25,
            adjustmentValueThreshold: 10000.0,
            issueQtyThreshold: 25,
            issueValueThreshold: 10000.0,
          },
        })
      : Promise.resolve(null),
    canViewAudit
      ? prisma.auditLog.findMany({
          where: storeId ? { storeId } : undefined,
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            entityType: true,
            entityId: true,
            action: true,
            reason: true,
            ipAddress: true,
            beforeJson: true,
            afterJson: true,
            createdAt: true,
            actor: {
              select: {
                name: true,
                email: true,
                role: true,
              },
            },
          },
        })
      : Promise.resolve([]),
    canViewAudit ? prisma.auditLog.count() : Promise.resolve(0),
  ]);

  return (
    <AdminConsole
      currentUserId={actor.id}
      initialUsers={users.map((u) => ({
        ...u,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
      }))}
      initialRoles={roles.map((r) => ({
        ...r,
        permissions: r.permissions.map((p) => p.permission),
        userCount: r._count.users,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }))}
      initialSuppliers={suppliers}
      initialSettings={{
        currencyCode: settings?.currencyCode ?? "INR",
        currencySymbol: settings?.currencySymbol ?? "₹",
        adjustmentQtyThreshold: settings?.adjustmentQtyThreshold ?? 25,
        adjustmentValueThreshold: Number(settings?.adjustmentValueThreshold ?? 10000),
        issueQtyThreshold: settings?.issueQtyThreshold ?? 25,
        issueValueThreshold: Number(settings?.issueValueThreshold ?? 10000),
      }}
      initialLogs={logs.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() }))}
      initialAuditTotal={totalAuditLogs}
      capabilities={{
        canManageUsers,
        canManageRoles,
        canManageSettings,
        canViewAudit,
        canExportAudit,
      }}
    />
  );
}
