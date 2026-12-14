import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateCustomRoleSchema } from "@/lib/validations";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyRoles } from "@/server/notifications";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_ROLES_MANAGE, {
      resource: "PATCH /api/admin/roles/[id]",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`admin-role-update:${actor.id}`, 30, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Rate limit exceeded. Please wait before modifying roles again.", 429);
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateCustomRoleSchema.parse(body);

    const existing = await prisma.customRole.findUnique({
      where: { id },
      include: {
        permissions: { select: { permission: true } },
        _count: { select: { users: true } },
      },
    });

    if (!existing) {
      return jsonError("Role not found.", 404);
    }
    if (!actor.isSuperAdmin) {
      if (existing.code === "SUPER_ADMIN") {
        return jsonError("Store Administrators cannot modify Super Admin role.", 403);
      }
      if (existing.storeId) {
        assertRecordStore(actor, existing.storeId, "custom role");
      } else if (existing.isSystem) {
        return jsonError("Only Platform Super Admin can modify shared system role templates.", 403);
      }
      if (parsed.permissions?.some((p) => p.startsWith("PLATFORM_"))) {
        return jsonError("Store Administrators cannot assign platform-level permissions.", 403);
      }
    }

    // Never allow deactivating core ADMIN or stripping its admin management permissions
    if (existing.code === "ADMIN") {
      if (parsed.isActive === false) {
        return jsonError("The primary Store Administrator role cannot be deactivated.", 400);
      }
      if (
        parsed.permissions &&
        (!parsed.permissions.includes(PERMISSIONS.ADMIN_USERS_MANAGE) ||
          !parsed.permissions.includes(PERMISSIONS.ADMIN_ROLES_MANAGE))
      ) {
        return jsonError(
          "Store Administrator must retain User and Role management permissions to prevent lockout.",
          400,
        );
      }
    }

    // Cannot deactivate any role while users are still assigned to it
    if (parsed.isActive === false && existing._count.users > 0) {
      return jsonError(
        `Cannot deactivate "${existing.name}" while ${existing._count.users} user(s) are assigned to it. Reassign users first.`,
        409,
      );
    }

    // Prevent duplicate names across roles
    if (parsed.name && parsed.name.toLowerCase() !== existing.name.toLowerCase()) {
      const nameCollision = await prisma.customRole.findFirst({
        where: {
          id: { not: id },
          name: { equals: parsed.name, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (nameCollision) {
        return jsonError(`Another role named "${parsed.name}" already exists.`, 409);
      }
    }

    const oldPerms = existing.permissions.map((p) => p.permission).sort();
    const nextPerms = parsed.permissions ? Array.from(new Set(parsed.permissions)).sort() : null;
    const permissionsChanged =
      nextPerms !== null &&
      (nextPerms.length !== oldPerms.length ||
        nextPerms.some((perm, idx) => perm !== oldPerms[idx]));
    const statusChanged = parsed.isActive !== undefined && parsed.isActive !== existing.isActive;

    const updated = await runReliableTransaction(async (tx) => {
      if (nextPerms !== null) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        if (nextPerms.length > 0) {
          await tx.rolePermission.createMany({
            data: nextPerms.map((permission) => ({ roleId: id, permission })),
          });
        }
      }

      const role = await tx.customRole.update({
        where: { id },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description || null }
            : {}),
          ...(parsed.defaultRoute !== undefined ? { defaultRoute: parsed.defaultRoute } : {}),
          ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
        },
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
      });

      // Immediately revoke stale JWT sessions for affected role holders when permissions or status change
      let revokedCount = 0;
      if (permissionsChanged || statusChanged) {
        const res = await tx.user.updateMany({
          where: {
            OR: [
              { customRoleId: id },
              ...(existing.isSystem ? [{ role: existing.code as never }] : []),
            ],
          },
          data: { tokenVersion: { increment: 1 } },
        });
        revokedCount = res.count;
      }

      await tx.auditLog.create({
        data: {
          entityType: "CustomRole",
          entityId: role.id,
          action: permissionsChanged ? "ROLE_PERMISSIONS_UPDATED" : "ROLE_UPDATED",
          actorId: actor.id,
          ipAddress,
          reason: `Updated role ${role.name}${revokedCount > 0 ? ` and invalidated ${revokedCount} session(s)` : ""}`,
          beforeJson: {
            name: existing.name,
            isActive: existing.isActive,
            permissions: oldPerms,
          },
          afterJson: {
            name: role.name,
            isActive: role.isActive,
            permissions: role.permissions.map((p) => p.permission),
            revokedSessions: revokedCount,
          },
        },
      });

      return {
        ...role,
        permissions: role.permissions.map((p) => p.permission),
        userCount: role._count.users,
      };
    });

    if (permissionsChanged || statusChanged) {
      await notifyRoles(["ADMIN"], {
        category: "ADMIN",
        title: "Role Permissions Updated",
        message: `Role "${updated.name}" (${updated.code}) permissions or status were modified.`,
        href: "/admin",
        entityType: "CustomRole",
        entityId: updated.id,
        eventKey: `admin-role-updated:${updated.id}:${updated.updatedAt.toISOString()}`,
        excludeUserId: actor.id,
      });
    }

    return NextResponse.json({ role: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_ROLES_MANAGE, {
      resource: "DELETE /api/admin/roles/[id]",
    });
    const ipAddress = getClientIp(request.headers);

    const { id } = await context.params;
    const existing = await prisma.customRole.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });

    if (!existing) {
      return jsonError("Role not found.", 404);
    }
    if (!actor.isSuperAdmin) {
      if (existing.code === "SUPER_ADMIN") {
        return jsonError("Store Administrators cannot modify Super Admin role.", 403);
      }
      if (existing.storeId) {
        assertRecordStore(actor, existing.storeId, "custom role");
      } else if (existing.isSystem) {
        return jsonError("Only Platform Super Admin can modify shared system role templates.", 403);
      }
    }
    if (existing.isSystem) {
      return jsonError("Predefined system roles cannot be deleted.", 400);
    }
    if (!actor.isSuperAdmin && existing.storeId) {
      assertRecordStore(actor, existing.storeId, "custom role");
    }
    if (existing._count.users > 0) {
      return jsonError(
        `Cannot delete "${existing.name}" while ${existing._count.users} user(s) remain assigned.`,
        409,
      );
    }

    await runReliableTransaction(async (tx) => {
      await tx.customRole.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          entityType: "CustomRole",
          entityId: existing.id,
          action: "ROLE_DELETED",
          actorId: actor.id,
          ipAddress,
          reason: `Deleted unused custom role ${existing.name} (${existing.code})`,
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
