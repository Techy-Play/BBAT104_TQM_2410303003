import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";
import { runStockReconciliation } from "@/server/reconciliation";

export async function POST() {
  try {
    const actor = await requireAuth(PERMISSIONS.RECONCILE_RUN, {
      resource: "POST /api/inventory/reconcile",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const summary = await runStockReconciliation(storeId);

    await prisma.auditLog.create({
      data: {
        storeId,
        entityType: "StockReconciliation",
        entityId: "GLOBAL",
        action: summary.isReconciled ? "RECONCILE_PASSED" : "RECONCILE_VARIANCE",
        actorId: actor.id,
        reason: `Checked ${summary.totalBalancePairs} pairs: ${summary.matchedPairs} matched, ${summary.discrepancyCount} discrepancies.`,
        afterJson: {
          totalOnHandUnits: summary.totalOnHandUnits,
          totalLedgerSumUnits: summary.totalLedgerSumUnits,
          totalInTransitUnits: summary.totalInTransitUnits,
          discrepancyCount: summary.discrepancyCount,
        },
      },
    });

    return NextResponse.json({ summary });
  } catch (error) {
    return handleApiError(error);
  }
}
