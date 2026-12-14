import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ALL_PERMISSION_VALUES,
  ROLE_META,
  ROLE_PERMISSIONS,
  VALID_PERMISSION_SET,
  type Permission,
} from "@/lib/rbac";

const SYSTEM_ROLES: Role[] = [
  "ADMIN",
  "INVENTORY_MANAGER",
  "PURCHASE_MANAGER",
  "STOREKEEPER",
  "BILLING_CASHIER",
  "TQM_AUDITOR",
  "B2B_CUSTOMER",
  "SUPPLIER",
];

/**
 * Ensures every predefined system Role exists as a persisted CustomRole with its
 * baseline permissions synced, and attaches matching users lacking customRoleId.
 */
export async function ensureSystemRolesSynced(tx?: Prisma.TransactionClient): Promise<void> {
  const db = tx ?? prisma;

  for (const roleCode of SYSTEM_ROLES) {
    const meta = ROLE_META[roleCode];
    const defaultPerms = Array.from(ROLE_PERMISSIONS[roleCode] ?? []);

    const existing = await db.customRole.findUnique({
      where: { code: roleCode },
      select: { id: true, permissions: { select: { id: true, permission: true } } },
    });

    if (!existing) {
      await db.customRole.create({
        data: {
          code: roleCode,
          name: meta.label,
          description: meta.summary,
          isSystem: true,
          isActive: true,
          defaultRoute: meta.defaultRoute,
          permissions: {
            create: defaultPerms.map((permission) => ({ permission })),
          },
        },
      });
    } else if (existing.permissions.length === 0 && defaultPerms.length > 0) {
      await db.rolePermission.createMany({
        data: defaultPerms.map((permission) => ({ roleId: existing.id, permission })),
        skipDuplicates: true,
      });
    }
  }
}

/**
 * Resolves effective permission set and role display metadata for a user.
 * If the user is bound to an active CustomRole with persisted permissions,
 * those DB permissions apply dynamically; otherwise fallback to ROLE_PERMISSIONS[user.role].
 */
export async function resolveEffectiveAccess(user: {
  id: string;
  role: Role;
  customRoleId: string | null;
}): Promise<{
  permissions: Permission[];
  permissionSet: Set<Permission>;
  roleLabel: string;
  roleCode: string;
  defaultRoute: string;
  roleActive: boolean;
}> {
  if (user.customRoleId) {
    const customRole = await prisma.customRole.findUnique({
      where: { id: user.customRoleId },
      select: {
        id: true,
        code: true,
        name: true,
        isActive: true,
        defaultRoute: true,
        permissions: { select: { permission: true } },
      },
    });

    if (customRole) {
      const perms = customRole.isActive
        ? customRole.permissions
            .map((p) => p.permission)
            .filter((p): p is Permission => VALID_PERMISSION_SET.has(p))
        : [];
      const set = new Set<Permission>(perms);
      return {
        permissions: perms,
        permissionSet: set,
        roleLabel: customRole.name,
        roleCode: customRole.code,
        defaultRoute: customRole.defaultRoute || "/",
        roleActive: customRole.isActive,
      };
    }
  }

  // Fallback to predefined system role lookup in DB if already synced, else static defaults
  const systemRole =
    user.role !== "CUSTOM"
      ? await prisma.customRole.findUnique({
          where: { code: user.role },
          select: {
            code: true,
            name: true,
            isActive: true,
            defaultRoute: true,
            permissions: { select: { permission: true } },
          },
        })
      : null;

  if (systemRole) {
    const perms = systemRole.isActive
      ? systemRole.permissions
          .map((p) => p.permission)
          .filter((p): p is Permission => VALID_PERMISSION_SET.has(p))
      : [];
    return {
      permissions: perms,
      permissionSet: new Set<Permission>(perms),
      roleLabel: systemRole.name,
      roleCode: systemRole.code,
      defaultRoute: systemRole.defaultRoute || ROLE_META[user.role].defaultRoute,
      roleActive: systemRole.isActive,
    };
  }

  const staticSet = ROLE_PERMISSIONS[user.role] ?? new Set<Permission>();
  const perms = Array.from(staticSet).filter((p): p is Permission =>
    ALL_PERMISSION_VALUES.includes(p),
  );
  return {
    permissions: perms,
    permissionSet: new Set<Permission>(perms),
    roleLabel: ROLE_META[user.role].label,
    roleCode: user.role,
    defaultRoute: ROLE_META[user.role].defaultRoute,
    roleActive: true,
  };
}

/**
 * Counts how many active users still hold full system administrative privileges
 * (ADMIN role OR customRole containing ADMIN_USERS_MANAGE + ADMIN_ROLES_MANAGE).
 */
export async function countRemainingActiveAdmins(excludeUserId?: string): Promise<number> {
  return prisma.user.count({
    where: {
      isActive: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      OR: [
        { role: "ADMIN" },
        {
          customRole: {
            isActive: true,
            permissions: {
              some: { permission: "ADMIN_USERS_MANAGE" },
            },
          },
        },
      ],
    },
  });
}

export function slugifyRoleCode(name: string): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36);
  return cleaned.length >= 2 && /^[A-Z]/.test(cleaned) ? cleaned : `CUSTOM_${cleaned || "ROLE"}`;
}
