import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { SuppliersWorkspace, type SupplierRow } from "@/components/suppliers-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.SUPPLIER_VIEW, { resource: "PAGE /suppliers" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

  const [settings, rawSuppliers] = await Promise.all([
    getStoreSettings(storeId),
    prisma.supplier.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: {
        _count: { select: { preferredProducts: true, purchaseOrders: true } },
        purchaseOrders: {
          select: {
            totalAmount: true,
            goodsReceipts: {
              select: {
                items: {
                  select: { acceptedQty: true, damagedQty: true, rejectedQty: true },
                },
              },
            },
          },
        },
      },
    }),
  ]);

  const initialSuppliers: SupplierRow[] = rawSuppliers.map((s) => {
    let acceptedUnits = 0;
    let defectiveUnits = 0;
    let totalOrderValue = 0;

    for (const po of s.purchaseOrders) {
      totalOrderValue += Number(po.totalAmount);
      for (const grn of po.goodsReceipts) {
        for (const item of grn.items) {
          acceptedUnits += item.acceptedQty;
          defectiveUnits += item.damagedQty + item.rejectedQty;
        }
      }
    }

    const total = acceptedUnits + defectiveUnits;
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      contactPerson: s.contactPerson,
      email: s.email,
      phone: s.phone,
      address: s.address,
      leadTimeDays: s.leadTimeDays,
      status: s.status,
      preferredProductCount: s._count.preferredProducts,
      purchaseOrderCount: s._count.purchaseOrders,
      totalOrderValue: Number(totalOrderValue.toFixed(2)),
      acceptedUnits,
      defectiveUnits,
      acceptanceRate: total > 0 ? Number(((acceptedUnits / total) * 100).toFixed(1)) : null,
    };
  });

  return (
    <SuppliersWorkspace
      userRole={actor.role}
      permissions={actor.permissions}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      initialSuppliers={initialSuppliers}
    />
  );
}
