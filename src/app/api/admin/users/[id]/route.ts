import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateUserSchema } from "@/lib/validations";
import { countRemainingActiveAdmins, ensureSystemRolesSynced } from "@/server/rbac-service";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyRoles, notifyUsersByIds } from "@/server/notifications";

const VALID_ROLE_ENUMS = new Set<string>(Object.values(Role));

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "PATCH /api/admin/users/[id]",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`admin-user-update:${actor.id}`, 30, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Rate limit exceeded. Please wait before modifying users again.", 429);
    }

    await ensureSystemRolesSynced();

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateUserSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        department: true,
        role: true,
        customRoleId: true,
        storeId: true,
        supplierId: true,
        isActive: true,
        mustChangePassword: true,
        tokenVersion: true,
      },
    });

    if (!existing) {
      return jsonError("User not found.", 404);
    }

    if (!actor.isSuperAdmin) {
      if (existing.role === "SUPER_ADMIN") {
        return jsonError("Store Administrators cannot modify Platform Super Admin accounts.", 403);
      }
      assertRecordStore(actor, existing.storeId, "user account");
    }

    if (parsed.email && parsed.email !== existing.email) {
      const dupEmail = await prisma.user.findUnique({
        where: { email: parsed.email },
        select: { id: true },
      });
      if (dupEmail) {
        return jsonError("Another user already uses that email address.", 409);
      }
    }

    if (parsed.username !== undefined && parsed.username !== existing.username) {
      if (parsed.username !== null) {
        const dupUser = await prisma.user.findUnique({
          where: { username: parsed.username },
          select: { id: true },
        });
        if (dupUser) {
          return jsonError(`Username "${parsed.username}" is already in use.`, 409);
        }
      }
    }

    let nextRole: Role = existing.role;
    let nextCustomRoleId: string | null = existing.customRoleId;
    let roleChanged = false;

    if (parsed.customRoleId !== undefined) {
      if (parsed.customRoleId) {
        const targetRole = await prisma.customRole.findUnique({
          where: { id: parsed.customRoleId },
          select: { id: true, code: true, name: true, isActive: true },
        });
        if (!targetRole) {
          return jsonError("Selected role not found.", 404);
        }
        if (!targetRole.isActive) {
          return jsonError(`Role "${targetRole.name}" is inactive and cannot be assigned.`, 400);
        }
        nextCustomRoleId = targetRole.id;
        nextRole = VALID_ROLE_ENUMS.has(targetRole.code)
          ? (targetRole.code as Role)
          : "CUSTOM";
      } else {
        nextCustomRoleId = null;
      }
      roleChanged =
        nextCustomRoleId !== existing.customRoleId || nextRole !== existing.role;
    } else if (parsed.role !== undefined && parsed.role !== existing.role) {
      nextRole = parsed.role;
      const sysRole = await prisma.customRole.findUnique({
        where: { code: parsed.role },
        select: { id: true },
      });
      nextCustomRoleId = sysRole?.id ?? null;
      roleChanged = true;
    }

    if (!actor.isSuperAdmin && roleChanged && nextRole === "SUPER_ADMIN") {
      return jsonError("Store Administrators cannot promote users to Platform Super Admin.", 403);
    }

    // Prevent self-lockout and prevent removing the last active administrator in the system
    if (actor.id === id) {
      if (parsed.isActive === false) {
        return jsonError("You cannot deactivate your own active administrator account.", 400);
      }
      if (roleChanged) {
        return jsonError("You cannot change your own role.", 400);
      }
    }

    if (existing.role === "ADMIN" && (parsed.isActive === false || (roleChanged && nextRole !== "ADMIN"))) {
      const remainingAdmins = await countRemainingActiveAdmins(id);
      if (remainingAdmins < 1) {
        return jsonError(
          "Cannot deactivate or demote the last active Administrator account.",
          409,
        );
      }
    }

    const shouldBumpTokenVersion =
      Boolean(parsed.revokeSessions) ||
      (parsed.isActive !== undefined && parsed.isActive !== existing.isActive) ||
      roleChanged ||
      Boolean(parsed.newPassword);

    const passwordHash = parsed.newPassword
      ? await bcrypt.hash(parsed.newPassword, 10)
      : undefined;

    const updated = await runReliableTransaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.email !== undefined ? { email: parsed.email } : {}),
          ...(parsed.username !== undefined ? { username: parsed.username } : {}),
          ...(parsed.department !== undefined ? { department: parsed.department } : {}),
          ...(parsed.supplierId !== undefined ? { supplierId: parsed.supplierId } : {}),
          ...(roleChanged ? { role: nextRole, customRoleId: nextCustomRoleId } : {}),
          ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
          ...(parsed.mustChangePassword !== undefined
            ? { mustChangePassword: parsed.mustChangePassword }
            : {}),
          ...(passwordHash !== undefined ? { passwordHash } : {}),
          ...(shouldBumpTokenVersion ? { tokenVersion: { increment: 1 } } : {}),
        },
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
          updatedAt: true,
          customRole: { select: { id: true, name: true, code: true, isActive: true } },
          supplier: { select: { id: true, name: true, code: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "User",
          entityId: user.id,
          action: shouldBumpTokenVersion ? "USER_UPDATE_AND_REVOKE" : "USER_UPDATE",
          actorId: actor.id,
          ipAddress,
          reason: parsed.revokeSessions
            ? "Explicit session revocation"
            : "Administrator account update",
          beforeJson: {
            name: existing.name,
            email: existing.email,
            username: existing.username,
            department: existing.department,
            role: existing.role,
            customRoleId: existing.customRoleId,
            isActive: existing.isActive,
            tokenVersion: existing.tokenVersion,
          },
          afterJson: {
            name: user.name,
            email: user.email,
            username: user.username,
            department: user.department,
            role: user.role,
            customRoleId: user.customRoleId,
            isActive: user.isActive,
            tokenVersion: user.tokenVersion,
            passwordReset: Boolean(parsed.newPassword),
          },
        },
      });

      return user;
    });

    if (roleChanged || (parsed.isActive !== undefined && parsed.isActive !== existing.isActive)) {
      await notifyRoles(["ADMIN"], {
        category: "ADMIN",
        title: "User Access Updated",
        message: `${updated.name} role/status updated (${updated.role}, ${updated.isActive ? "active" : "inactive"}).`,
        href: "/admin",
        entityType: "User",
        entityId: updated.id,
        eventKey: `admin-user-updated:${updated.id}:v${updated.tokenVersion}`,
        excludeUserId: actor.id,
      });
      if (updated.isActive && roleChanged) {
        await notifyUsersByIds([updated.id], {
          category: "ADMIN",
          title: "Role Assignment Updated",
          message: `Your StockFlow role was updated to ${updated.customRole?.name ?? updated.role}.`,
          href: "/",
          entityType: "User",
          entityId: updated.id,
          eventKey: `user-role-changed:${updated.id}:v${updated.tokenVersion}`,
        });
      }
    }

    return NextResponse.json({ user: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
