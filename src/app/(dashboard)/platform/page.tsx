import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { PlatformWorkspace } from "@/components/platform-workspace";
import { AuthError, ForbiddenError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PlatformPage() {
  let actor;
  try {
    actor = await requireAuth(
      [PERMISSIONS.PLATFORM_STORES_MANAGE, PERMISSIONS.PLATFORM_STATS_VIEW],
      { resource: "PAGE /platform" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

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

  return (
    <PlatformWorkspace
      canManageStores={actor.permissions.includes(PERMISSIONS.PLATFORM_STORES_MANAGE)}
      initialStores={stores.map((s) => ({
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
      }))}
      initialAuditLogs={auditLogs.map((l) => ({
        id: l.id,
        entityType: l.entityType,
        entityId: l.entityId,
        action: l.action,
        reason: l.reason,
        createdAt: l.createdAt.toISOString(),
        actor: l.actor,
      }))}
    />
  );
}
