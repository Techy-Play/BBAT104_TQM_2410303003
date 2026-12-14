import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import {
  InventoryWorkspace,
  type AdjustmentRow,
  type IssueRow,
  type LedgerRow,
  type ReturnRow,
} from "@/components/inventory-workspace";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  let actor;
  try {
    actor = await requireAuth(
      [
        PERMISSIONS.INVENTORY_VIEW,
        PERMISSIONS.ISSUE_CREATE,
        PERMISSIONS.RETURN_CREATE,
        PERMISSIONS.ADJUSTMENT_REQUEST,
      ],
      { resource: "PAGE /inventory" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const [settings, warehouses, products, issues, returnsList, adjustments, movements] =
    await Promise.all([
      getStoreSettings(storeId),
      prisma.warehouse.findMany({
        where: { ...storeFilter, isActive: true },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true },
      }),
      prisma.product.findMany({
        where: storeFilter,
        orderBy: { sku: "asc" },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          weightedAvgCost: true,
          status: true,
          stockBalances: {
            select: { warehouseId: true, quantityOnHand: true },
          },
        },
      }),
      prisma.materialIssue.findMany({
        where: storeFilter,
        orderBy: { issuedAt: "desc" },
        take: 40,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          issuedBy: { select: { id: true, name: true, role: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      }),
      prisma.materialReturn.findMany({
        where: storeFilter,
        orderBy: { returnedAt: "desc" },
        take: 40,
        include: {
          issue: { select: { issueNumber: true, recipientDepartment: true } },
          warehouse: { select: { code: true, name: true } },
          returnedBy: { select: { name: true, role: true } },
          items: {
            include: {
              product: { select: { sku: true, name: true, unit: true } },
            },
          },
        },
      }),
      prisma.stockAdjustment.findMany({
        where: storeFilter,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          product: { select: { id: true, sku: true, name: true, unit: true } },
          requestedBy: { select: { id: true, name: true, role: true } },
          approvedBy: { select: { id: true, name: true, role: true } },
        },
      }),
      prisma.stockMovement.findMany({
        where: storeFilter,
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          movementNumber: true,
          type: true,
          quantityDelta: true,
          auditQty: true,
          previousStock: true,
          resultingStock: true,
          referenceCode: true,
          reason: true,
          createdAt: true,
          product: { select: { sku: true, name: true, unit: true } },
          warehouse: { select: { code: true, name: true } },
          performedBy: { select: { name: true, role: true } },
          approvedBy: { select: { name: true, role: true } },
        },
      }),
    ]);

  const initialIssues: IssueRow[] = issues.map((i) => ({
    id: i.id,
    issueNumber: i.issueNumber,
    recipientDepartment: i.recipientDepartment,
    recipientName: i.recipientName,
    status: i.status,
    requiresApproval: i.requiresApproval,
    rejectionReason: i.rejectionReason,
    totalQty: i.totalQty,
    totalEstimatedValue: Number(i.totalEstimatedValue),
    issuedAt: i.issuedAt.toISOString(),
    warehouse: i.warehouse,
    issuedBy: i.issuedBy,
    approvedBy: i.approvedBy,
    items: i.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      issuedQty: it.issuedQty,
      returnedQty: it.returnedQty,
      unitCost: Number(it.unitCost),
      product: it.product,
    })),
  }));

  const initialReturns: ReturnRow[] = returnsList.map((r) => ({
    id: r.id,
    returnNumber: r.returnNumber,
    reason: r.reason,
    returnedAt: r.returnedAt.toISOString(),
    issue: r.issue,
    warehouse: r.warehouse,
    returnedBy: r.returnedBy,
    items: r.items.map((it) => ({
      id: it.id,
      returnQty: it.returnQty,
      product: it.product,
    })),
  }));

  const initialAdjustments: AdjustmentRow[] = adjustments.map((a) => ({
    id: a.id,
    adjNumber: a.adjNumber,
    type: a.type,
    quantity: a.quantity,
    estimatedValue: Number(a.estimatedValue),
    requiresAdminApproval: a.requiresAdminApproval,
    reason: a.reason,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    warehouse: a.warehouse,
    product: a.product,
    requestedBy: a.requestedBy,
    approvedBy: a.approvedBy,
  }));

  const initialMovements: LedgerRow[] = movements.map((m) => ({
    ...m,
    createdAt: m.createdAt.toISOString(),
  }));

  return (
    <InventoryWorkspace
      currentUserId={actor.id}
      userRole={actor.role}
      permissions={actor.permissions}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      thresholds={{
        issueQtyThreshold: settings?.issueQtyThreshold ?? 25,
        issueValueThreshold: Number(settings?.issueValueThreshold ?? 10000),
        adjustmentQtyThreshold: settings?.adjustmentQtyThreshold ?? 25,
        adjustmentValueThreshold: Number(settings?.adjustmentValueThreshold ?? 10000),
      }}
      warehouses={warehouses}
      products={products.map((p) => ({
        ...p,
        weightedAvgCost: Number(p.weightedAvgCost),
      }))}
      initialIssues={initialIssues}
      initialReturns={initialReturns}
      initialAdjustments={initialAdjustments}
      initialMovements={initialMovements}
    />
  );
}
