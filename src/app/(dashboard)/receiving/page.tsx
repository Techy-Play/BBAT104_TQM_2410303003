import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import {
  ReceivingWorkspace,
  type GrnRow,
  type ReceivablePoRow,
} from "@/components/receiving-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function ReceivingPage() {
  let actor;
  try {
    actor = await requireAuth(
      [PERMISSIONS.GRN_RECEIVE, PERMISSIONS.GRN_VERIFY_DISCREPANCY, PERMISSIONS.INVENTORY_VIEW],
      { resource: "PAGE /receiving" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const [openPos, grns] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { ...storeFilter, status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] } },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: { select: { code: true, name: true } },
        warehouse: { select: { code: true, name: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
        dispatches: {
          where: { status: "SUBMITTED" },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            dispatchNumber: true,
            carrier: true,
            trackingRef: true,
            dispatchQtyInfo: true,
          },
        },
      },
    }),
    prisma.goodsReceipt.findMany({
      where: storeFilter,
      orderBy: { receivedAt: "desc" },
      take: 40,
      include: {
        po: {
          select: {
            id: true,
            poNumber: true,
            status: true,
            supplier: { select: { code: true, name: true } },
          },
        },
        warehouse: { select: { id: true, code: true, name: true } },
        receivedBy: { select: { id: true, name: true, role: true } },
        verifiedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
      },
    }),
  ]);

  const initialPos: ReceivablePoRow[] = openPos.map((po) => ({
    id: po.id,
    poNumber: po.poNumber,
    status: po.status,
    supplier: po.supplier,
    warehouse: po.warehouse,
    items: po.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      orderedQty: it.orderedQty,
      receivedAcceptedQty: it.receivedAcceptedQty,
      unitCost: Number(it.unitCost),
      product: it.product,
    })),
    dispatches: po.dispatches,
  }));

  const initialGrns: GrnRow[] = grns.map((g) => ({
    id: g.id,
    grnNumber: g.grnNumber,
    status: g.status,
    receivedAt: g.receivedAt.toISOString(),
    verifiedAt: g.verifiedAt?.toISOString() ?? null,
    po: g.po,
    warehouse: g.warehouse,
    receivedBy: g.receivedBy,
    verifiedBy: g.verifiedBy,
    items: g.items.map((it) => ({
      id: it.id,
      orderedQtySnapshot: it.orderedQtySnapshot,
      receivedQty: it.receivedQty,
      acceptedQty: it.acceptedQty,
      damagedQty: it.damagedQty,
      rejectedQty: it.rejectedQty,
      excessQty: it.excessQty,
      discrepancyStatus: it.discrepancyStatus,
      excessDecision: it.excessDecision,
      defectDecision: it.defectDecision,
      discrepancyNotes: it.discrepancyNotes,
      batchNumber: it.batchNumber,
      product: it.product,
    })),
  }));

  return (
    <ReceivingWorkspace
      currentUserId={actor.id}
      userRole={actor.role}
      permissions={actor.permissions}
      initialPos={initialPos}
      initialGrns={initialGrns}
    />
  );
}
