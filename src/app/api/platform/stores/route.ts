import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { createStoreSchema, handleApiError, jsonError } from "@/lib/validations";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyRoles } from "@/server/notifications";
import { ensureSystemRolesSynced } from "@/server/rbac-service";

export async function GET() {
  try {
    await requireAuth([PERMISSIONS.PLATFORM_STORES_MANAGE, PERMISSIONS.PLATFORM_STATS_VIEW], {
      resource: "GET /api/platform/stores",
    });

    const [stores, auditLogs, openDefectsByStore] = await Promise.all([
      prisma.store.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        include: {
          _count: {
            select: {
              users: true,
              warehouses: true,
              products: true,
              purchaseOrders: true,
              posSales: true,
              sellerOrders: true,
            },
          },
          users: {
            where: { role: "ADMIN", isActive: true },
            select: { id: true, name: true, email: true, username: true },
            take: 3,
          },
        },
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [{ entityType: "Store" }, { storeId: null }],
        },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          actor: { select: { name: true, email: true, role: true } },
        },
      }),
      prisma.defectLog.groupBy({
        by: ["storeId"],
        where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
        _count: { _all: true },
      }),
    ]);

    const defectCountMap = new Map(
      openDefectsByStore.map((d) => [d.storeId ?? "PLATFORM", d._count._all]),
    );

    return NextResponse.json({
      stores: stores.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        location: s.location,
        status: s.status,
        currencySymbol: s.currencySymbol,
        createdAt: s.createdAt.toISOString(),
        admins: s.users,
        openDefectsCount: defectCountMap.get(s.id) ?? 0,
        counts: s._count,
      })),
      platformAuditLogs: auditLogs.map((l) => ({
        id: l.id,
        entityType: l.entityType,
        entityId: l.entityId,
        action: l.action,
        reason: l.reason,
        createdAt: l.createdAt.toISOString(),
        actor: l.actor,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PLATFORM_STORES_MANAGE, {
      resource: "POST /api/platform/stores",
    });

    const ipAddress = getClientIp(request.headers);
    const rate = await checkDistributedRateLimit(`platform-store-create:${actor.id}`, 15, 60 * 1000);
    if (!rate.allowed) {
      return jsonError("Too many store creation requests. Wait briefly.", 429);
    }

    await ensureSystemRolesSynced();

    const body = await request.json();
    const parsed = createStoreSchema.parse(body);

    const [dupStore, dupEmail, dupUsername, adminRole] = await Promise.all([
      prisma.store.findUnique({ where: { code: parsed.code }, select: { id: true } }),
      prisma.user.findUnique({ where: { email: parsed.adminEmail }, select: { id: true } }),
      prisma.user.findUnique({ where: { username: parsed.adminUsername }, select: { id: true } }),
      prisma.customRole.findUnique({ where: { code: "ADMIN" }, select: { id: true } }),
    ]);

    if (dupStore) {
      return jsonError(`Store code "${parsed.code}" already exists.`, 409);
    }
    if (dupEmail) {
      return jsonError(`Email "${parsed.adminEmail}" is already registered.`, 409);
    }
    if (dupUsername) {
      return jsonError(`Username "${parsed.adminUsername}" is already taken.`, 409);
    }

    const passwordHash = await bcrypt.hash(parsed.adminPassword, 10);

    const created = await runReliableTransaction(async (tx) => {
      const store = await tx.store.create({
        data: {
          code: parsed.code,
          name: parsed.name,
          location: parsed.location || null,
          status: "ACTIVE",
          createdById: actor.id,
        },
      });

      await tx.warehouse.create({
        data: {
          storeId: store.id,
          code: `${parsed.code}-WH-MAIN`,
          name: `${parsed.name} Main Warehouse`,
          address: parsed.location || null,
          isActive: true,
        },
      });

      const storeAdmin = await tx.user.create({
        data: {
          storeId: store.id,
          name: parsed.adminName,
          email: parsed.adminEmail,
          username: parsed.adminUsername,
          department: `${parsed.name} Governance`,
          role: "ADMIN",
          customRoleId: adminRole?.id ?? null,
          passwordHash,
          isActive: true,
          mustChangePassword: false,
          tokenVersion: 1,
        },
        select: {
          id: true,
          name: true,
          email: true,
          username: true,
          role: true,
          storeId: true,
        },
      });

      await tx.auditLog.create({
        data: {
          storeId: store.id,
          entityType: "Store",
          entityId: store.id,
          action: "STORE_CREATED",
          actorId: actor.id,
          ipAddress,
          reason: `Provisioned store ${store.code} (${store.name}) with Store Admin ${storeAdmin.email}`,
          afterJson: {
            code: store.code,
            name: store.name,
            location: store.location,
            adminEmail: storeAdmin.email,
          },
        },
      });

      return { store, storeAdmin };
    });

    await notifyRoles(["SUPER_ADMIN"], {
      category: "PLATFORM",
      title: "New Store Provisioned",
      message: `${created.store.code} — ${created.store.name} created with Store Admin ${created.storeAdmin.email}.`,
      href: "/platform",
      entityType: "Store",
      entityId: created.store.id,
      eventKey: `platform-store-created:${created.store.id}`,
      excludeUserId: actor.id,
    });

    return NextResponse.json(
      {
        store: {
          ...created.store,
          createdAt: created.store.createdAt.toISOString(),
        },
        storeAdmin: created.storeAdmin,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
