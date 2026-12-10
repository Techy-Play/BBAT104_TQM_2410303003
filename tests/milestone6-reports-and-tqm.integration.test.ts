import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildXlsxBuffer } from "@/lib/export-utils";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { getDashboardAnalytics } from "@/server/analytics";
import { generateReport } from "@/server/reports";
import {
  createDefectLog,
  createPdcaAction,
  getTqmOverview,
  updateDefectStatus,
  updateFmeaItem,
  updatePdcaAction,
} from "@/server/tqm";

describe("Milestone 6 — Dashboard Analytics, Reports & Live TQM Hub Integration", () => {
  let adminId: string;
  let storekeeperRole: "STOREKEEPER";
  const createdDefectIds: string[] = [];
  const createdPdcaIds: string[] = [];

  beforeAll(async () => {
    const [admin, sk] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@stockflow.demo" } }),
      prisma.user.findUniqueOrThrow({ where: { email: "storekeeper@stockflow.demo" } }),
    ]);
    adminId = admin.id;
    storekeeperRole = sk.role as "STOREKEEPER";
  });

  afterAll(async () => {
    if (createdPdcaIds.length > 0) {
      await prisma.pdcaAction.deleteMany({ where: { id: { in: createdPdcaIds } } });
    }
    if (createdDefectIds.length > 0) {
      await prisma.defectLog.deleteMany({ where: { id: { in: createdDefectIds } } });
    }
    await prisma.auditLog.deleteMany({
      where: {
        entityType: { in: ["DEFECT", "PDCA", "FMEA"] },
        reason: { contains: "M6_TEST_" },
      },
    });
    await prisma.$disconnect();
  });

  it("keeps live Dashboard analytics tied strictly to real Neon StockMovement & Product records", async () => {
    const [analytics, activeCount] = await Promise.all([
      getDashboardAnalytics(),
      prisma.product.count({ where: { status: "ACTIVE" } }),
    ]);

    expect(activeCount).toBeGreaterThanOrEqual(12);
    expect(analytics.categoryValuation.length).toBeGreaterThan(0);
    expect(analytics.turnoverOverall.currentOnHandUnits).toBeGreaterThan(0);
    expect(analytics.lowStockItems.length).toBeGreaterThanOrEqual(2);
    expect(analytics.recentMovements.length).toBeGreaterThan(0);
  });

  it("generates all 6 operational reports accurately and enforces Storekeeper export restriction", async () => {
    // Decision 1 verification against live DB user role
    expect(hasPermission(storekeeperRole, PERMISSIONS.REPORTS_VIEW)).toBe(true);
    expect(hasPermission(storekeeperRole, PERMISSIONS.REPORTS_EXPORT)).toBe(false);

    const stockRpt = await generateReport({ type: "stock" });
    const valRpt = await generateReport({ type: "valuation" });
    const lowRpt = await generateReport({ type: "low_stock" });
    const movRpt = await generateReport({ type: "movements" });
    const purRpt = await generateReport({ type: "purchases" });
    const actRpt = await generateReport({ type: "user_activity" });

    expect(stockRpt.rows.length).toBeGreaterThan(0);
    expect(stockRpt.dbMs).toBeGreaterThan(0);
    expect(valRpt.columns).toContain("In-Transit Qty");
    expect(lowRpt.rows.length).toBeGreaterThanOrEqual(2);
    expect(movRpt.rows.length).toBeGreaterThan(0);
    expect(purRpt.columns[0]).toBe("PO Number");
    expect(actRpt.rows.length).toBeGreaterThan(0);

    const xlsxBuf = await buildXlsxBuffer({
      title: valRpt.title,
      subtitle: valRpt.subtitle,
      sheetName: valRpt.type,
      headers: valRpt.columns,
      rows: valRpt.rows.slice(0, 10),
    });
    expect(xlsxBuf.subarray(0, 2).toString("utf8")).toBe("PK");
  });

  it("persists FMEA RPN updates, live DefectLog checksheet entries, Pareto/Fishbone, and PDCA cycles", async () => {
    const initial = await getTqmOverview();
    expect(initial.fmeaItems.length).toBeGreaterThanOrEqual(4);
    const targetFmea = initial.fmeaItems[0]!;
    const originalSnapshot = {
      severity: targetFmea.severity,
      occurrence: targetFmea.occurrence,
      detection: targetFmea.detection,
      pokaYokeControl: targetFmea.pokaYokeControl,
      mitigationAction: targetFmea.mitigationAction,
      ownerRole: targetFmea.ownerRole as
        | "ADMIN"
        | "INVENTORY_MANAGER"
        | "PURCHASE_MANAGER"
        | "STOREKEEPER",
    };

    try {
      const updatedFmea = await updateFmeaItem(adminId, targetFmea.id, {
        ...originalSnapshot,
        severity: 8,
        occurrence: 3,
        detection: 4,
      });
      expect(updatedFmea.rpn).toBe(96);

      const defect = await createDefectLog(adminId, {
        module: "GRN_RECEIVING",
        title: "M6_TEST_Wet outer packaging",
        description: "M6_TEST_Captured during Milestone 6 TQM integration verification",
        rootCauseCategory: "PROCESS",
        severity: "MEDIUM",
        fmeaItemId: targetFmea.id,
      });
      createdDefectIds.push(defect.id);

      const resolved = await updateDefectStatus(adminId, defect.id, "RESOLVED");
      expect(resolved.status).toBe("RESOLVED");
      expect(resolved.resolvedAt).not.toBeNull();

      const pdca = await createPdcaAction(adminId, {
        cycleName: "M6_TEST_Packaging Moisture Audit",
        planText: "M6_TEST_Require dock inspection before GRN entry",
        doText: "Added dock moisture checksheet step",
        checkText: "0 wet cartons on next 5 deliveries",
        actText: "Standardized in SOP",
        baselineMetric: "2 damaged boxes/wk",
        targetMetric: "0 damaged boxes/wk",
        measuredMetric: "0 damaged boxes/wk",
        defectLogId: defect.id,
      });
      createdPdcaIds.push(pdca.id);

      const advanced = await updatePdcaAction(adminId, pdca.id, { status: "COMPLETED" });
      expect(advanced.status).toBe("COMPLETED");

      const after = await getTqmOverview();
      expect(after.pareto.some((b) => b.module === "GRN_RECEIVING")).toBe(true);
      expect(
        after.fishbone.find((b) => b.category === "PROCESS")?.items.some((i) => i.id === defect.id),
      ).toBe(true);
    } finally {
      await updateFmeaItem(adminId, targetFmea.id, originalSnapshot);
    }
  });
});
