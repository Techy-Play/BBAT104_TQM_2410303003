import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { ReportsWorkspace } from "@/components/reports-workspace";
import { AuthError, ForbiddenError, requireAuth } from "@/lib/auth";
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

  const [warehouses, categories, suppliers] = await Promise.all([
    prisma.warehouse.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.category.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.supplier.findMany({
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
