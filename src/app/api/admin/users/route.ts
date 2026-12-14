import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { createUserSchema, handleApiError, jsonError } from "@/lib/validations";
import { ensureSystemRolesSynced } from "@/server/rbac-service";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyRoles } from "@/server/notifications";

const VALID_ROLE_ENUMS = new Set<string>(Object.values(Role));

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "GET /api/admin/users",
    });
    const actorStoreId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const users = await prisma.user.findMany({
      where: actorStoreId
        ? { storeId: actorStoreId, role: { not: "SUPER_ADMIN" } }
        : undefined,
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
        updatedAt: true,
        customRole: { select: { id: true, name: true, code: true, isActive: true } },
        supplier: { select: { id: true, name: true, code: true } },
      },
    });

    return NextResponse.json({ users });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "POST /api/admin/users",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`admin-user-create:${actor.id}`, 20, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many user creation requests. Please try again shortly.", 429);
    }

    await ensureSystemRolesSynced();

    const body = await request.json();
    const parsed = createUserSchema.parse(body);

    const dupEmail = await prisma.user.findUnique({
      where: { email: parsed.email },
      select: { id: true },
    });
    if (dupEmail) {
      return jsonError("A user with this email already exists.", 409);
    }

    if (parsed.username) {
      const dupUsername = await prisma.user.findUnique({
        where: { username: parsed.username },
        select: { id: true },
      });
      if (dupUsername) {
        return jsonError(`Username "${parsed.username}" is already taken.`, 409);
      }
    }

    let resolvedRole: Role = parsed.role;
    let resolvedCustomRoleId: string | null = null;

    if (parsed.customRoleId) {
      const targetRole = await prisma.customRole.findUnique({
        where: { id: parsed.customRoleId },
        select: { id: true, code: true, name: true, isActive: true },
      });
      if (!targetRole) {
        return jsonError("Selected role was not found.", 404);
      }
      if (!targetRole.isActive) {
        return jsonError(`Role "${targetRole.name}" is inactive and cannot be assigned.`, 400);
      }
      resolvedCustomRoleId = targetRole.id;
      resolvedRole = VALID_ROLE_ENUMS.has(targetRole.code)
        ? (targetRole.code as Role)
        : "CUSTOM";
    } else {
      const matchedSystemRole = await prisma.customRole.findUnique({
        where: { code: parsed.role },
        select: { id: true, isActive: true },
      });
      if (matchedSystemRole) {
        if (!matchedSystemRole.isActive) {
          return jsonError("Selected role is inactive.", 400);
        }
        resolvedCustomRoleId = matchedSystemRole.id;
      }
    }

    if (resolvedRole === "SUPPLIER" && parsed.supplierId) {
      const sup = await prisma.supplier.findUnique({
        where: { id: parsed.supplierId },
        select: { id: true },
      });
      if (!sup) {
        return jsonError("Linked supplier not found.", 404);
      }
    }

    if (!actor.isSuperAdmin && resolvedRole === "SUPER_ADMIN") {
      return jsonError("Store Administrators cannot create Platform Super Admin accounts.", 403);
    }

    const actorStoreId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const assignedStoreId =
      resolvedRole === "SUPER_ADMIN" || resolvedRole === "B2B_CUSTOMER" || resolvedRole === "SUPPLIER"
        ? null
        : actorStoreId;

    const passwordHash = await bcrypt.hash(parsed.password, 10);

    const created = await runReliableTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.name,
          email: parsed.email,
          username: parsed.username ?? null,
          department: parsed.department ?? null,
          passwordHash,
          role: resolvedRole,
          customRoleId: resolvedCustomRoleId,
          storeId: assignedStoreId,
          supplierId: parsed.supplierId ?? null,
          isActive: parsed.isActive,
          mustChangePassword: parsed.mustChangePassword,
          tokenVersion: 1,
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
          customRole: { select: { id: true, name: true, code: true, isActive: true } },
          supplier: { select: { id: true, name: true, code: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          storeId: assignedStoreId,
          entityType: "User",
          entityId: user.id,
          action: "USER_CREATE",
          actorId: actor.id,
          ipAddress,
          reason: `Created user ${user.email} (${user.customRole?.name ?? user.role})`,
          afterJson: {
            email: user.email,
            username: user.username,
            name: user.name,
            department: user.department,
            role: user.role,
            customRoleId: user.customRoleId,
            isActive: user.isActive,
            mustChangePassword: user.mustChangePassword,
          },
        },
      });

      return user;
    });

    await notifyRoles(["ADMIN"], {
      category: "ADMIN",
      title: "New User Created",
      message: `${created.name} (${created.customRole?.name ?? created.role}) was added to StockFlow.`,
      href: "/admin",
      entityType: "User",
      entityId: created.id,
      eventKey: `admin-user-created:${created.id}`,
      excludeUserId: actor.id,
    });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
