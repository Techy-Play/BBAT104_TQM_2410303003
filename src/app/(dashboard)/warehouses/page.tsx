import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import {
  WarehousesWorkspace,
  type TransferRow,
  type WarehouseCard,
} from "@/components/warehouses-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function WarehousesPage() {
  let actor;
  try {
    actor = await requireAuth(
      [
        PERMISSIONS.INVENTORY_VIEW,
        PERMISSIONS.TRANSFER_REQUEST,
        PERMISSIONS.TRANSFER_APPROVE,
        PERMISSIONS.TRANSFER_DISPATCH_RECEIVE,
      ],
      { resource: "PAGE /warehouses" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const [settings, rawWarehouses, activeProducts, rawTransfers] = await Promise.all([
    getStoreSettings(storeId),
    prisma.warehouse.findMany({
      where: { ...storeFilter, isActive: true },
      orderBy: { code: "asc" },
      include: {
        locations: { orderBy: { code: "asc" }, select: { id: true, code: true, zone: true } },
        stockBalances: {
          select: {
            productId: true,
            quantityOnHand: true,
            product: { select: { weightedAvgCost: true } },
          },
        },
      },
    }),
    prisma.product.findMany({
      where: { ...storeFilter, status: "ACTIVE" },
      orderBy: { sku: "asc" },
      select: { id: true, sku: true, name: true, unit: true },
    }),
    prisma.stockTransfer.findMany({
      where: storeFilter,
      orderBy: { requestedAt: "desc" },
      take: 40,
      include: {
        sourceWarehouse: { select: { id: true, code: true, name: true } },
        destinationWarehouse: { select: { id: true, code: true, name: true } },
        requestedBy: { select: { id: true, name: true, role: true } },
        approvedBy: { select: { id: true, name: true, role: true } },
        dispatchedBy: { select: { id: true, name: true, role: true } },
        receivedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true, weightedAvgCost: true },
            },
          },
        },
      },
    }),
  ]);

  const stockByProduct: Record<string, Record<string, number>> = {};
  const warehouses: WarehouseCard[] = rawWarehouses.map((w) => {
    let onHandUnits = 0;
    let onHandValuation = 0;
    for (const b of w.stockBalances) {
      onHandUnits += b.quantityOnHand;
      onHandValuation += b.quantityOnHand * Number(b.product.weightedAvgCost);
      const prodStock = (stockByProduct[b.productId] ??= {});
      prodStock[w.id] = b.quantityOnHand;
    }
    return {
      id: w.id,
      code: w.code,
      name: w.name,
      address: w.address,
      onHandUnits,
      onHandValuation: Number(onHandValuation.toFixed(2)),
      locations: w.locations,
    };
  });

  const activeProductsWithStock = activeProducts.map((p) => ({
    ...p,
    stockByWarehouse: stockByProduct[p.id] ?? {},
  }));

  const initialTransfers: TransferRow[] = rawTransfers.map((t) => ({
    id: t.id,
    transferNumber: t.transferNumber,
    status: t.status,
    requestedAt: t.requestedAt.toISOString(),
    approvedAt: t.approvedAt?.toISOString() ?? null,
    dispatchedAt: t.dispatchedAt?.toISOString() ?? null,
    receivedAt: t.receivedAt?.toISOString() ?? null,
    sourceWarehouse: t.sourceWarehouse,
    destinationWarehouse: t.destinationWarehouse,
    requestedBy: t.requestedBy,
    approvedBy: t.approvedBy,
    dispatchedBy: t.dispatchedBy,
    receivedBy: t.receivedBy,
    items: t.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      requestedQty: it.requestedQty,
      dispatchedQty: it.dispatchedQty,
      receivedQty: it.receivedQty,
      transitLossQty: it.transitLossQty,
      discrepancyReason: it.discrepancyReason,
      product: {
        ...it.product,
        weightedAvgCost: Number(it.product.weightedAvgCost),
      },
    })),
  }));

  return (
    <WarehousesWorkspace
      currentUserId={actor.id}
      userRole={actor.role}
      permissions={actor.permissions}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      warehouses={warehouses}
      activeProducts={activeProductsWithStock}
      initialTransfers={initialTransfers}
    />
  );
}
