import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { ProductsWorkspace, type ProductRow } from "@/components/products-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";
import { searchProductsOptimized } from "@/server/search";

export const dynamic = "force-dynamic";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "PAGE /products" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};
  const sp = await searchParams;
  const initialQ = sp.q?.trim() ?? "";

  const [settings, categories, suppliers, warehouses, initialSearch, presets] =
    await Promise.all([
      getStoreSettings(storeId),
      prisma.category.findMany({
        where: storeFilter,
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true },
      }),
      prisma.supplier.findMany({
        where: storeFilter,
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true, status: true },
      }),
      prisma.warehouse.findMany({
        where: { ...storeFilter, isActive: true },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true },
      }),
      searchProductsOptimized({
        storeId,
        q: initialQ,
        sortBy: "createdAt",
        sortOrder: "desc",
        page: 1,
        pageSize: 20,
      }),
      prisma.savedSearchPreset.findMany({
        where: { userId: actor.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);

  return (
    <ProductsWorkspace
      userRole={actor.role}
      permissions={actor.permissions}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      categories={categories}
      suppliers={suppliers}
      warehouses={warehouses}
      initialProducts={initialSearch.products as ProductRow[]}
      initialTotal={initialSearch.pagination.total}
      initialQuery={initialQ}
      initialPresets={presets.map((p) => ({
        id: p.id,
        name: p.name,
        filtersJson: (p.filtersJson ?? {}) as Record<string, string>,
        sortBy: p.sortBy,
        sortOrder: p.sortOrder as "asc" | "desc",
      }))}
    />
  );
}
