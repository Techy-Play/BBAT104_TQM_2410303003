import type {
  DefectSeverity,
  DefectStatus,
  PdcaStage,
  Role,
  RootCauseCategory,
} from "@prisma/client";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { ForbiddenError } from "@/lib/rbac";
import { runReliableTransaction } from "@/server/db-tx";
import { runStockReconciliation } from "@/server/reconciliation";
import { DomainConflictError } from "@/server/stock-engine";

export function calculateRpn(
  severity: number,
  occurrence: number,
  detection: number,
): number {
  return severity * occurrence * detection;
}

export interface ParetoBucket {
  module: string;
  count: number;
  pct: number;
  cumulativePct: number;
  isVitalFew: boolean;
}

export function buildParetoFromDefects(
  defects: Array<{ module: string }>,
): ParetoBucket[] {
  if (defects.length === 0) return [];
  const counts = new Map<string, number>();
  for (const d of defects) {
    counts.set(d.module, (counts.get(d.module) ?? 0) + 1);
  }
  const total = defects.length;
  const sorted = Array.from(counts.entries())
    .map(([module, count]) => ({ module, count }))
    .sort((a, b) => b.count - a.count || a.module.localeCompare(b.module));

  let running = 0;
  return sorted.map((entry) => {
    const prevCumPct = Number(((running / total) * 100).toFixed(1));
    running += entry.count;
    const pct = Number(((entry.count / total) * 100).toFixed(1));
    const cumulativePct = Number(((running / total) * 100).toFixed(1));
    return {
      module: entry.module,
      count: entry.count,
      pct,
      cumulativePct,
      isVitalFew: prevCumPct < 80,
    };
  });
}

export interface FishboneBranch {
  category: RootCauseCategory;
  label: string;
  count: number;
  items: Array<{
    id: string;
    defectCode: string;
    title: string;
    module: string;
    severity: DefectSeverity;
    status: DefectStatus;
  }>;
}

const FISHBONE_LABELS: Record<RootCauseCategory, string> = {
  PEOPLE: "Man / People (Operator & Training)",
  PROCESS: "Method / Process (SOP & Approvals)",
  SOFTWARE_CODE: "Machine / Software Code & Validation",
  INFRASTRUCTURE: "Environment / Infrastructure & DB",
};

export function buildFishboneFromDefects(
  defects: Array<{
    id: string;
    defectCode: string;
    title: string;
    module: string;
    rootCauseCategory: RootCauseCategory;
    severity: DefectSeverity;
    status: DefectStatus;
  }>,
): FishboneBranch[] {
  const order: RootCauseCategory[] = [
    "PEOPLE",
    "PROCESS",
    "SOFTWARE_CODE",
    "INFRASTRUCTURE",
  ];
  return order.map((category) => {
    const matched = defects.filter((d) => d.rootCauseCategory === category);
    return {
      category,
      label: FISHBONE_LABELS[category],
      count: matched.length,
      items: matched.slice(0, 8).map((d) => ({
        id: d.id,
        defectCode: d.defectCode,
        title: d.title,
        module: d.module,
        severity: d.severity,
        status: d.status,
      })),
    };
  });
}

export const HOUSE_OF_QUALITY_MATRIX = [
  {
    vocId: "VOC-01",
    stakeholderNeed: "Zero negative stock / accurate warehouse counts",
    importance: 5,
    ctqMetric: "Ledger Reconciliation Mismatch = 0",
    pokaYokeControl: "ON CONFLICT + SELECT FOR UPDATE + CHECK (quantityOnHand >= 0)",
    targetSpec: "100% balance vs. StockMovement ledger match",
    moduleLink: "/inventory",
  },
  {
    vocId: "VOC-02",
    stakeholderNeed: "Q13 Faster Search & Retrieval under catalog growth",
    importance: 5,
    ctqMetric: "Indexed Lookup & Query Plan Optimization (BTREE + pg_trgm)",
    pokaYokeControl: "Composite BTREE/GIN trigram indexes + CTE pagination + EXPLAIN guard",
    targetSpec: "Order-of-magnitude DB engine speedup on 10K/25K scales",
    moduleLink: "/benchmarks",
  },
  {
    vocId: "VOC-03",
    stakeholderNeed: "Dual-control approval governance across roles",
    importance: 5,
    ctqMetric: "Self-Approval Violation Rate = 0",
    pokaYokeControl: "Universal assertNotSelfApproval() + requireAuth() RBAC + AuditLog",
    targetSpec: "HTTP 403 block + AUTH_DENIED audit entry on all violations",
    moduleLink: "/admin",
  },
  {
    vocId: "VOC-04",
    stakeholderNeed: "Prevent duplicate GRN receiving & catch vendor defects",
    importance: 4,
    ctqMetric: "Duplicate GRN Count = 0; Discrepancy Capture = 100%",
    pokaYokeControl: "Idempotency UUID + PO remaining-qty lock + DefectLog verification",
    targetSpec: "All damaged/rejected/excess held in DISCREPANCY_PENDING",
    moduleLink: "/receiving",
  },
  {
    vocId: "VOC-05",
    stakeholderNeed: "Safe inter-warehouse stock tracking & transit accountability",
    importance: 4,
    ctqMetric: "In-Transit Balance Reconciliation = 100%",
    pokaYokeControl: "4-stage Transfer lifecycle + TRANSIT_LOSS movement & DefectLog",
    targetSpec: "Dispatched = Received + Transit Loss across warehouses",
    moduleLink: "/warehouses",
  },
] as const;

export async function getTqmOverview(storeId?: string | null) {
  const storeFilter = storeId ? { storeId } : {};
  const [
    fmeaItems,
    defects,
    pdcaActions,
    reconciliation,
    grnSums,
    authDeniedCount,
    benchmarks25k,
  ] = await Promise.all([
    prisma.fmeaItem.findMany({
      orderBy: [{ rpn: "desc" }, { processStep: "asc" }],
      include: { _count: { select: { defects: true } } },
    }),
    prisma.defectLog.findMany({
      where: storeFilter,
      orderBy: { createdAt: "desc" },
      include: {
        reportedBy: { select: { id: true, name: true, role: true } },
        fmeaItem: { select: { id: true, processStep: true } },
      },
    }),
    prisma.pdcaAction.findMany({
      where: storeFilter,
      orderBy: { createdAt: "desc" },
      include: {
        owner: { select: { id: true, name: true, role: true } },
        defectLog: { select: { id: true, defectCode: true, title: true } },
      },
    }),
    runStockReconciliation(storeId),
    prisma.goodsReceiptItem.aggregate({
      where: storeId ? { grn: { storeId } } : undefined,
      _sum: {
        receivedQty: true,
        acceptedQty: true,
        damagedQty: true,
        rejectedQty: true,
      },
    }),
    prisma.auditLog.count({ where: { ...storeFilter, action: "AUTH_DENIED" } }),
    prisma.performanceBenchmark.findMany({
      where: { datasetSize: 25000 },
      select: { searchMethod: true, avgDbMs: true },
    }),
  ]);

  const pareto = buildParetoFromDefects(defects);
  const fishbone = buildFishboneFromDefects(defects);

  const totalReceived = grnSums._sum.receivedQty ?? 0;
  const totalAccepted = grnSums._sum.acceptedQty ?? 0;
  const grnAcceptancePct =
    totalReceived > 0
      ? Number(((totalAccepted / totalReceived) * 100).toFixed(1))
      : null;

  const indexed25k = benchmarks25k.filter((b) => b.searchMethod === "INDEXED_BTREE_GIN");
  const unindexed25k = benchmarks25k.filter(
    (b) => b.searchMethod === "UNINDEXED_SEQ_SCAN",
  );
  const avgIndexed25kMs =
    indexed25k.length > 0
      ? Number(
          (
            indexed25k.reduce((s, b) => s + b.avgDbMs, 0) / indexed25k.length
          ).toFixed(2),
        )
      : null;
  const avgUnindexed25kMs =
    unindexed25k.length > 0
      ? Number(
          (
            unindexed25k.reduce((s, b) => s + b.avgDbMs, 0) / unindexed25k.length
          ).toFixed(2),
        )
      : null;

  return {
    houseOfQuality: HOUSE_OF_QUALITY_MATRIX,
    fmeaItems: fmeaItems.map((f) => ({
      ...f,
      updatedAt: f.updatedAt.toISOString(),
    })),
    defects: defects.map((d) => ({
      ...d,
      createdAt: d.createdAt.toISOString(),
      resolvedAt: d.resolvedAt ? d.resolvedAt.toISOString() : null,
    })),
    pareto,
    fishbone,
    pdcaActions: pdcaActions.map((p) => ({
      ...p,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    liveKpis: {
      reconciledPairs: reconciliation.totalBalancePairs,
      discrepancyCount: reconciliation.discrepancyCount,
      grnAcceptancePct,
      grnTotalReceived: totalReceived,
      openDefects: defects.filter((d) => d.status !== "RESOLVED").length,
      totalDefects: defects.length,
      activePdca: pdcaActions.filter((p) => p.status !== "COMPLETED").length,
      completedPdca: pdcaActions.filter((p) => p.status === "COMPLETED").length,
      authDeniedBlocked: authDeniedCount,
      avgIndexed25kMs,
      avgUnindexed25kMs,
    },
  };
}

export async function updateFmeaItem(
  actorId: string,
  fmeaId: string,
  input: {
    severity: number;
    occurrence: number;
    detection: number;
    pokaYokeControl: string;
    mitigationAction: string;
    ownerRole: Role;
  },
) {
  const rpn = calculateRpn(input.severity, input.occurrence, input.detection);
  return runReliableTransaction(async (tx) => {
    const updated = await tx.fmeaItem.update({
      where: { id: fmeaId },
      data: {
        severity: input.severity,
        occurrence: input.occurrence,
        detection: input.detection,
        rpn,
        pokaYokeControl: input.pokaYokeControl,
        mitigationAction: input.mitigationAction,
        ownerRole: input.ownerRole,
      },
      include: { _count: { select: { defects: true } } },
    });

    await tx.auditLog.create({
      data: {
        entityType: "FMEA",
        entityId: updated.id,
        action: "FMEA_UPDATED",
        actorId,
        reason: `Updated FMEA '${updated.processStep}' RPN=${updated.rpn} (S=${input.severity}, O=${input.occurrence}, D=${input.detection})`,
      },
    });

    return { ...updated, updatedAt: updated.updatedAt.toISOString() };
  });
}

export async function createDefectLog(
  actorId: string,
  input: {
    module: string;
    title: string;
    description: string;
    rootCauseCategory: RootCauseCategory;
    severity: DefectSeverity;
    fmeaItemId?: string;
  },
  storeId?: string | null,
) {
  const defectCode = `DEF-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;

  return runReliableTransaction(async (tx) => {
    const created = await tx.defectLog.create({
      data: {
        ...(storeId ? { storeId } : {}),
        defectCode,
        module: input.module,
        title: input.title,
        description: input.description,
        rootCauseCategory: input.rootCauseCategory,
        severity: input.severity,
        status: "OPEN",
        fmeaItemId: input.fmeaItemId || null,
        reportedById: actorId,
      },
      include: {
        reportedBy: { select: { id: true, name: true, role: true } },
        fmeaItem: { select: { id: true, processStep: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        ...(storeId ? { storeId } : {}),
        entityType: "DEFECT",
        entityId: created.id,
        action: "DEFECT_LOGGED",
        actorId,
        reason: `${created.defectCode} [${created.module}/${created.severity}]: ${created.title}`,
      },
    });

    return {
      ...created,
      createdAt: created.createdAt.toISOString(),
      resolvedAt: null,
    };
  });
}

export async function updateDefectStatus(
  actorId: string,
  defectId: string,
  status: DefectStatus,
  storeId?: string | null,
) {
  return runReliableTransaction(async (tx) => {
    const existing = await tx.defectLog.findUnique({
      where: { id: defectId },
      select: { id: true, storeId: true },
    });
    if (!existing) {
      throw new DomainConflictError("Defect log not found.");
    }
    if (storeId && existing.storeId !== storeId) {
      throw new ForbiddenError("Cross-store access denied for this defect log.");
    }

    const updated = await tx.defectLog.update({
      where: { id: defectId },
      data: {
        status,
        resolvedAt: status === "RESOLVED" ? new Date() : null,
      },
      include: {
        reportedBy: { select: { id: true, name: true, role: true } },
        fmeaItem: { select: { id: true, processStep: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        ...(existing.storeId ? { storeId: existing.storeId } : {}),
        entityType: "DEFECT",
        entityId: updated.id,
        action: "DEFECT_STATUS_UPDATED",
        actorId,
        reason: `${updated.defectCode} transitioned to ${status}`,
      },
    });

    return {
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
    };
  });
}

export async function createPdcaAction(
  actorId: string,
  input: {
    cycleName: string;
    planText: string;
    doText: string;
    checkText: string;
    actText: string;
    baselineMetric: string;
    targetMetric: string;
    measuredMetric: string;
    defectLogId?: string;
  },
  storeId?: string | null,
) {
  return runReliableTransaction(async (tx) => {
    const created = await tx.pdcaAction.create({
      data: {
        ...(storeId ? { storeId } : {}),
        cycleName: input.cycleName,
        planText: input.planText,
        doText: input.doText,
        checkText: input.checkText,
        actText: input.actText,
        baselineMetric: input.baselineMetric,
        targetMetric: input.targetMetric,
        measuredMetric: input.measuredMetric,
        status: "PLAN",
        defectLogId: input.defectLogId || null,
        ownerId: actorId,
      },
      include: {
        owner: { select: { id: true, name: true, role: true } },
        defectLog: { select: { id: true, defectCode: true, title: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        ...(storeId ? { storeId } : {}),
        entityType: "PDCA",
        entityId: created.id,
        action: "PDCA_CREATED",
        actorId,
        reason: `Started PDCA cycle '${created.cycleName}'`,
      },
    });

    return {
      ...created,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  });
}

export async function updatePdcaAction(
  actorId: string,
  pdcaId: string,
  input: {
    status?: PdcaStage;
    doText?: string;
    checkText?: string;
    actText?: string;
    measuredMetric?: string;
  },
  storeId?: string | null,
) {
  return runReliableTransaction(async (tx) => {
    const existing = await tx.pdcaAction.findUnique({
      where: { id: pdcaId },
      select: { id: true, storeId: true },
    });
    if (!existing) {
      throw new DomainConflictError("PDCA cycle not found.");
    }
    if (storeId && existing.storeId !== storeId) {
      throw new ForbiddenError("Cross-store access denied for this PDCA cycle.");
    }

    const updated = await tx.pdcaAction.update({
      where: { id: pdcaId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.doText !== undefined ? { doText: input.doText } : {}),
        ...(input.checkText !== undefined ? { checkText: input.checkText } : {}),
        ...(input.actText !== undefined ? { actText: input.actText } : {}),
        ...(input.measuredMetric !== undefined
          ? { measuredMetric: input.measuredMetric }
          : {}),
      },
      include: {
        owner: { select: { id: true, name: true, role: true } },
        defectLog: { select: { id: true, defectCode: true, title: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        ...(existing.storeId ? { storeId: existing.storeId } : {}),
        entityType: "PDCA",
        entityId: updated.id,
        action: "PDCA_UPDATED",
        actorId,
        reason: `Updated PDCA cycle '${updated.cycleName}' (${updated.status})`,
      },
    });

    return {
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  });
}
