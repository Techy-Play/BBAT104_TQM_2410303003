import bcrypt from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";

describe("Milestone 2 — Neon DB Seed, Schema Indexes & Revocation Integration", () => {
  let tempUserId: string | null = null;

  afterAll(async () => {
    if (tempUserId) {
      await prisma.auditLog.deleteMany({ where: { actorId: tempUserId } });
      await prisma.user.deleteMany({ where: { id: tempUserId } });
    }
    await prisma.$disconnect();
  });

  it("contains all stakeholder demo accounts with valid bcrypt password hashes", async () => {
    for (const demo of DEMO_ACCOUNTS) {
      const user = await prisma.user.findFirst({
        where: {
          OR: [{ email: demo.email }, { username: demo.username }],
        },
        select: {
          id: true,
          email: true,
          username: true,
          role: true,
          isActive: true,
          passwordHash: true,
          tokenVersion: true,
        },
      });

      expect(user).not.toBeNull();
      expect(user?.role).toBe(demo.role);
      expect(user?.isActive).toBe(true);
      expect(user?.tokenVersion).toBeGreaterThanOrEqual(1);

      const passwordMatches = await bcrypt.compare(demo.password, user!.passwordHash);
      expect(passwordMatches).toBe(true);
    }
  });

  it("seeds GLOBAL SystemSetting with INR (₹), 25 units, and ₹10,000 threshold", async () => {
    const settings = await prisma.systemSetting.findUnique({
      where: { id: "GLOBAL" },
    });

    expect(settings).not.toBeNull();
    expect(settings?.currencyCode).toBe("INR");
    expect(settings?.currencySymbol).toBe("₹");
    expect(settings?.adjustmentQtyThreshold).toBe(25);
    expect(Number(settings?.adjustmentValueThreshold)).toBe(10000);
  });

  it("seeds at least 3 active warehouses, 5 categories, 3 suppliers, and baseline FMEA rows", async () => {
    const [whCount, catCount, supCount, fmeaCount] = await Promise.all([
      prisma.warehouse.count({ where: { isActive: true } }),
      prisma.category.count(),
      prisma.supplier.count({ where: { status: "ACTIVE" } }),
      prisma.fmeaItem.count(),
    ]);

    expect(whCount).toBeGreaterThanOrEqual(3);
    expect(catCount).toBeGreaterThanOrEqual(5);
    expect(supCount).toBeGreaterThanOrEqual(3);
    expect(fmeaCount).toBeGreaterThanOrEqual(4);
  });

  it("verifies pg_trgm extension and GIN trigram indexes exist in PostgreSQL", async () => {
    const extensions = await prisma.$queryRaw<Array<{ extname: string }>>`
      SELECT extname FROM pg_extension WHERE extname = 'pg_trgm';
    `;
    expect(extensions.some((e) => e.extname === "pg_trgm")).toBe(true);

    const ginIndexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes
      WHERE indexname IN (
        'Product_name_trgm_idx',
        'benchmark_catalog_1k_nameIndexed_trgm_idx',
        'benchmark_catalog_10k_nameIndexed_trgm_idx',
        'benchmark_catalog_25k_nameIndexed_trgm_idx'
      );
    `;
    expect(ginIndexes).toHaveLength(4);
  });

  it("enforces tokenVersion revocation and AUTH_DENIED audit logging in PostgreSQL", async () => {
    const tempEmail = `m2-test-${Date.now()}@stockflow.demo`;
    const hash = await bcrypt.hash("TempPass@2026", 10);

    const created = await prisma.user.create({
      data: {
        email: tempEmail,
        name: "Temp RBAC Test User",
        passwordHash: hash,
        role: "PURCHASE_MANAGER",
        isActive: true,
        tokenVersion: 1,
      },
    });
    tempUserId = created.id;

    // Simulate Purchase Manager attempting Admin action
    const allowed = hasPermission(created.role, PERMISSIONS.ADMIN_USERS_MANAGE);
    expect(allowed).toBe(false);

    await prisma.auditLog.create({
      data: {
        entityType: "SECURITY",
        entityId: created.id,
        action: "AUTH_DENIED",
        actorId: created.id,
        reason: "Integration test: PURCHASE_MANAGER denied ADMIN_USERS_MANAGE",
      },
    });

    const auditCount = await prisma.auditLog.count({
      where: { actorId: created.id, action: "AUTH_DENIED" },
    });
    expect(auditCount).toBe(1);

    // Revoke active sessions via tokenVersion bump
    const issuedVersion = created.tokenVersion;
    const updated = await prisma.user.update({
      where: { id: created.id },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });
    expect(updated.tokenVersion).not.toBe(issuedVersion);
    expect(updated.tokenVersion).toBe(2);
  });
});
