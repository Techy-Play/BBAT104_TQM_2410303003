import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { ReportsWorkspace } from "@/components/reports-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.REPORTS_VIEW, {
      resource: "PAGE /reports",
    });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const [warehouses, categories, suppliers] = await Promise.all([
    prisma.warehouse.findMany({
      where: { ...storeFilter, isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.category.findMany({
      where: storeFilter,
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.supplier.findMany({
      where: storeFilter,
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);

  return (
    <ReportsWorkspace
      userRole={actor.role}
      canExport={hasPermission(actor.role, PERMISSIONS.REPORTS_EXPORT, actor.permissions)}
      warehouses={warehouses}
      categories={categories}
      suppliers={suppliers}
    />
  );
}
