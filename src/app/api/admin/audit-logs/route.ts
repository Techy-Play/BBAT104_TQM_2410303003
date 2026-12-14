import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { buildCsvBuffer, buildPdfBuffer, type CellValue } from "@/lib/export-utils";
import { formatUtcDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, ValidationError } from "@/lib/validations";

function buildAuditWhere(searchParams: URLSearchParams): Prisma.AuditLogWhereInput {
  const action = searchParams.get("action")?.trim();
  const entityType = searchParams.get("entityType")?.trim();
  const q = searchParams.get("q")?.trim();
  const dateFrom = searchParams.get("dateFrom")?.trim();
  const dateTo = searchParams.get("dateTo")?.trim();

  const where: Prisma.AuditLogWhereInput = {};

  if (action && action !== "ALL") {
    where.action = action;
  }
  if (entityType && entityType !== "ALL") {
    where.entityType = entityType;
  }

  if (dateFrom || dateTo) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (dateFrom) {
      const from = new Date(`${dateFrom}T00:00:00.000Z`);
      if (Number.isNaN(from.getTime())) {
        throw new ValidationError("Invalid dateFrom filter.");
      }
      createdAt.gte = from;
    }
    if (dateTo) {
      const to = new Date(`${dateTo}T23:59:59.999Z`);
      if (Number.isNaN(to.getTime())) {
        throw new ValidationError("Invalid dateTo filter.");
      }
      createdAt.lte = to;
    }
    where.createdAt = createdAt;
  }

  if (q) {
    where.OR = [
      { action: { contains: q, mode: "insensitive" } },
      { entityType: { contains: q, mode: "insensitive" } },
      { entityId: { contains: q, mode: "insensitive" } },
      { reason: { contains: q, mode: "insensitive" } },
      { ipAddress: { contains: q, mode: "insensitive" } },
      { actor: { name: { contains: q, mode: "insensitive" } } },
      { actor: { email: { contains: q, mode: "insensitive" } } },
    ];
  }

  return where;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const format = (searchParams.get("format") ?? "json").toLowerCase();

    const actor = await requireAuth(PERMISSIONS.ADMIN_AUDIT_VIEW, {
      resource: "GET /api/admin/audit-logs",
    });

    if (format === "csv" || format === "pdf") {
      if (!actor.permissions.includes(PERMISSIONS.REPORTS_EXPORT)) {
        return jsonError("Audit export requires REPORTS_EXPORT permission.", 403);
      }
      const rate = await checkDistributedRateLimit(`audit-export:${actor.id}`, 15, 60 * 1000);
      if (!rate.allowed) {
        return jsonError("Too many audit exports requested. Wait a moment.", 429);
      }
    }

    const where = buildAuditWhere(searchParams);
    if (!actor.isSuperAdmin) {
      where.storeId = requireStoreScope(actor);
    }

    if (format === "csv" || format === "pdf") {
      const exportRows = await prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 2000,
        select: {
          createdAt: true,
          action: true,
          entityType: true,
          entityId: true,
          reason: true,
          ipAddress: true,
          actor: { select: { name: true, email: true, role: true } },
        },
      });

      const headers = ["Timestamp (UTC)", "Action", "Entity", "Entity ID", "Actor", "Role", "IP", "Reason"];
      const rows: CellValue[][] = exportRows.map((log) => [
        formatUtcDateTime(log.createdAt),
        log.action,
        log.entityType,
        log.entityId,
        log.actor ? `${log.actor.name} <${log.actor.email}>` : "System",
        log.actor?.role ?? "SYSTEM",
        log.ipAddress ?? "—",
        log.reason ?? "",
      ]);

      const dateTag = new Date().toISOString().slice(0, 10);
      if (format === "csv") {
        const buf = buildCsvBuffer(headers, rows);
        return new NextResponse(new Uint8Array(buf), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="stockflow-audit-${dateTag}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      }

      const pdfBuf = buildPdfBuffer({
        title: "StockFlow — Security & Compliance Audit Trail",
        subtitle: `Exported ${formatUtcDateTime(new Date())} | Rows: ${exportRows.length} (capped at 2,000)`,
        headers,
        rows,
      });
      return new NextResponse(new Uint8Array(pdfBuf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="stockflow-audit-${dateTag}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(50, Math.max(5, Number(searchParams.get("pageSize") ?? 25)));

    const [logs, total, distinctActions, distinctEntities] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          entityType: true,
          entityId: true,
          action: true,
          reason: true,
          ipAddress: true,
          beforeJson: true,
          afterJson: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        distinct: ["action"],
        select: { action: true },
        orderBy: { action: "asc" },
        take: 100,
      }),
      prisma.auditLog.findMany({
        distinct: ["entityType"],
        select: { entityType: true },
        orderBy: { entityType: "asc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      logs,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      facets: {
        actions: distinctActions.map((a) => a.action),
        entityTypes: distinctEntities.map((e) => e.entityType),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
