import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import {
  PurchasesWorkspace,
  type PoRow,
  type PrRow,
} from "@/components/purchases-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listStoreInvoices } from "@/server/ap-invoices";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PurchasesPage() {
  let actor;
  try {
    actor = await requireAuth(
      [
        PERMISSIONS.PURCHASING_VIEW,
        PERMISSIONS.PR_CREATE,
        PERMISSIONS.PR_APPROVE,
        PERMISSIONS.PO_CREATE,
        PERMISSIONS.PO_APPROVE,
        PERMISSIONS.INVOICE_CREATE,
        PERMISSIONS.INVOICE_APPROVE,
      ],
      { resource: "PAGE /purchases" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const [settings, warehouses, activeSuppliers, activeProducts, prs, pos, initialInvoices] =
    await Promise.all([
      getStoreSettings(storeId),
      prisma.warehouse.findMany({
        where: { ...storeFilter, isActive: true },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true },
      }),
      prisma.supplier.findMany({
        where: { ...storeFilter, status: "ACTIVE" },
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true },
      }),
      prisma.product.findMany({
        where: { ...storeFilter, status: "ACTIVE" },
        orderBy: { sku: "asc" },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          costPrice: true,
          weightedAvgCost: true,
        },
      }),
      prisma.purchaseRequest.findMany({
        where: storeFilter,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          requestedBy: { select: { id: true, name: true, role: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      }),
      prisma.purchaseOrder.findMany({
        where: storeFilter,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          supplier: { select: { id: true, code: true, name: true, status: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          pr: { select: { id: true, prNumber: true } },
          createdBy: { select: { id: true, name: true, role: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      }),
      listStoreInvoices(storeId),
    ]);

  const initialPrs: PrRow[] = prs.map((pr) => ({
    id: pr.id,
    prNumber: pr.prNumber,
    status: pr.status,
    notes: pr.notes,
    createdAt: pr.createdAt.toISOString(),
    warehouse: pr.warehouse,
    requestedBy: pr.requestedBy,
    approvedBy: pr.approvedBy,
    purchaseOrder: pr.purchaseOrder,
    items: pr.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      requestedQty: it.requestedQty,
      estimatedUnitCost: Number(it.estimatedUnitCost),
      product: it.product,
    })),
  }));

  const initialPos: PoRow[] = pos.map((po) => ({
    id: po.id,
    poNumber: po.poNumber,
    status: po.status,
    totalAmount: Number(po.totalAmount),
    expectedDeliveryDate: po.expectedDeliveryDate?.toISOString() ?? null,
    createdAt: po.createdAt.toISOString(),
    supplier: po.supplier,
    warehouse: po.warehouse,
    pr: po.pr,
    createdBy: po.createdBy,
    approvedBy: po.approvedBy,
    items: po.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      orderedQty: it.orderedQty,
      receivedAcceptedQty: it.receivedAcceptedQty,
      unitCost: Number(it.unitCost),
      product: it.product,
    })),
  }));

  return (
    <PurchasesWorkspace
      currentUserId={actor.id}
      userRole={actor.role}
      permissions={actor.permissions}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      warehouses={warehouses}
      activeSuppliers={activeSuppliers}
      activeProducts={activeProducts.map((p) => ({
        ...p,
        costPrice: Number(p.costPrice),
        weightedAvgCost: Number(p.weightedAvgCost),
      }))}
      initialPrs={initialPrs}
      initialPos={initialPos}
      initialInvoices={initialInvoices}
    />
  );
}
