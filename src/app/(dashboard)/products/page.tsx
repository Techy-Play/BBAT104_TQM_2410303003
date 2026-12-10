import { redirect } from "next/navigation";
import { ProductsWorkspace, type ProductRow } from "@/components/products-workspace";
import { AuthError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "PAGE /products" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/login");
    throw error;
  }

  const [settings, categories, suppliers, warehouses, rawProducts] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { id: "GLOBAL" } }),
    prisma.category.findMany({
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.supplier.findMany({
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, status: true },
    }),
    prisma.warehouse.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.product.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 20,
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        description: true,
        unit: true,
        costPrice: true,
        weightedAvgCost: true,
        sellingPrice: true,
        minStockLevel: true,
        reorderQty: true,
        status: true,
        category: { select: { id: true, code: true, name: true } },
        preferredSupplier: { select: { id: true, code: true, name: true, status: true } },
        stockBalances: {
          select: {
            warehouseId: true,
            quantityOnHand: true,
            warehouse: { select: { id: true, code: true, name: true } },
          },
        },
      },
    }),
  ]);

  const total = await prisma.product.count();

  const initialProducts: ProductRow[] = rawProducts.map((p) => {
    const totalOnHand = p.stockBalances.reduce((acc, b) => acc + b.quantityOnHand, 0);
    const stockState =
      totalOnHand <= 0
        ? "OUT_OF_STOCK"
        : totalOnHand <= p.minStockLevel
          ? "LOW_STOCK"
          : "IN_STOCK";
    return {
      ...p,
      costPrice: Number(p.costPrice),
      weightedAvgCost: Number(p.weightedAvgCost),
      sellingPrice: Number(p.sellingPrice),
      totalOnHand,
      totalValuation: Number((totalOnHand * Number(p.weightedAvgCost)).toFixed(2)),
      stockState,
    };
  });

  return (
    <ProductsWorkspace
      userRole={actor.role}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      categories={categories}
      suppliers={suppliers}
      warehouses={warehouses}
      initialProducts={initialProducts}
      initialTotal={total}
    />
  );
}
