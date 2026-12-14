import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { createCustomRoleSchema, handleApiError, jsonError } from "@/lib/validations";
import { ensureSystemRolesSynced, slugifyRoleCode } from "@/server/rbac-service";
import { runReliableTransaction } from "@/server/db-tx";

export async function GET() {
  try {
    const actor = await requireAuth([PERMISSIONS.ADMIN_ROLES_MANAGE, PERMISSIONS.ADMIN_USERS_MANAGE], {
      resource: "GET /api/admin/roles",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    await ensureSystemRolesSynced();

    const roles = await prisma.customRole.findMany({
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
        permissions: {
          select: { permission: true },
          orderBy: { permission: "asc" },
        },
        _count: {
          select: { users: true },
        },
      },
    });

    return NextResponse.json({
      roles: roles.map((r) => ({
        ...r,
        permissions: r.permissions.map((p) => p.permission),
        userCount: r._count.users,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_ROLES_MANAGE, {
      resource: "POST /api/admin/roles",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`admin-role-create:${actor.id}`, 20, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many role creation requests. Please try again shortly.", 429);
    }

    const body = await request.json();
    const parsed = createCustomRoleSchema.parse(body);

    const code = parsed.code ?? slugifyRoleCode(parsed.name);

    const duplicate = await prisma.customRole.findFirst({
      where: {
        OR: [
          { code },
          { name: { equals: parsed.name, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, code: true },
    });

    if (duplicate) {
      return jsonError(
        `A role named "${duplicate.name}" (${duplicate.code}) already exists.`,
        409,
      );
    }

    const uniquePerms = Array.from(new Set(parsed.permissions));
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    if (!actor.isSuperAdmin && uniquePerms.some((p) => p.startsWith("PLATFORM_"))) {
      return jsonError("Store Administrators cannot grant platform-level permissions.", 403);
    }

    const created = await runReliableTransaction(async (tx) => {
      const role = await tx.customRole.create({
        data: {
          storeId,
          code,
          name: parsed.name,
          description: parsed.description || null,
          isSystem: false,
          isActive: true,
          defaultRoute: parsed.defaultRoute,
          permissions: {
            create: uniquePerms.map((permission) => ({ permission })),
          },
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

      await tx.auditLog.create({
        data: {
          storeId,
          entityType: "CustomRole",
          entityId: role.id,
          action: "ROLE_CREATE",
          actorId: actor.id,
          ipAddress,
          reason: `Created custom role ${role.name} (${role.code}) with ${uniquePerms.length} permissions`,
          afterJson: {
            code: role.code,
            name: role.name,
            permissions: uniquePerms,
          },
        },
      });

      return {
        ...role,
        permissions: role.permissions.map((p) => p.permission),
        userCount: role._count.users,
      };
    });

    return NextResponse.json({ role: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
