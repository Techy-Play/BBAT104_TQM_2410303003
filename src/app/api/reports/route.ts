import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import {
  buildCsvBuffer,
  buildPdfBuffer,
  buildXlsxBuffer,
} from "@/lib/export-utils";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, reportQuerySchema } from "@/lib/validations";
import { generateReport } from "@/server/reports";

export async function GET(request: Request) {
  const apiStart = performance.now();
  try {
    const actor = await requireAuth(PERMISSIONS.REPORTS_VIEW, {
      resource: "GET /api/reports",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const { searchParams } = new URL(request.url);
    const parsed = reportQuerySchema.parse({
      type: searchParams.get("type") ?? undefined,
      format: searchParams.get("format") ?? undefined,
      fullExport: searchParams.get("fullExport") ?? undefined,
      warehouseId: searchParams.get("warehouseId") ?? undefined,
      categoryId: searchParams.get("categoryId") ?? undefined,
      supplierId: searchParams.get("supplierId") ?? undefined,
      dateFrom: searchParams.get("dateFrom") ?? undefined,
      dateTo: searchParams.get("dateTo") ?? undefined,
      q: searchParams.get("q") ?? undefined,
    });

    const clientIp = getClientIp(request.headers);

    // Decision 1 (DEC-21): Enforce REPORTS_EXPORT server-side on CSV/XLSX/PDF exports.
    // STOREKEEPER has REPORTS_VIEW only and receives HTTP 403 + AuditLog(AUTH_DENIED).
    if (parsed.format !== "json") {
      await requireAuth(PERMISSIONS.REPORTS_EXPORT, {
        resource: `GET /api/reports?type=${parsed.type}&format=${parsed.format}`,
      });

      const [userLimit, ipLimit] = await Promise.all([
        checkDistributedRateLimit(`report-export:user:${actor.id}`, 20, 60 * 1000),
        checkDistributedRateLimit(`report-export:ip:${clientIp}`, 40, 60 * 1000),
      ]);
      if (!userLimit.allowed || !ipLimit.allowed) {
        const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds, 1);
        const res = jsonError(
          "Report export rate limit reached. Please wait before downloading another file.",
          429,
        );
        res.headers.set("Retry-After", String(retryAfter));
        return res;
      }
    }

    const report = await generateReport({
      type: parsed.type,
      storeId,
      warehouseId: parsed.warehouseId || undefined,
      categoryId: parsed.categoryId || undefined,
      supplierId: parsed.supplierId || undefined,
      dateFrom: parsed.dateFrom || undefined,
      dateTo: parsed.dateTo || undefined,
      q: parsed.q || undefined,
      fullExport: parsed.format !== "json" || parsed.fullExport === "1",
    });

    if (parsed.format === "json") {
      const apiMs = Number((performance.now() - apiStart).toFixed(2));
      return NextResponse.json({
        ...report,
        totalRows: report.rows.length,
        timing: {
          dbMs: report.dbMs,
          apiMs: Math.max(report.dbMs, apiMs),
        },
      });
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const baseName = `stockflow-${report.type}-report-${stamp}`;

    await prisma.auditLog.create({
      data: {
        entityType: "REPORT",
        entityId: `${report.type}:${parsed.format.toUpperCase()}`,
        action: "REPORT_EXPORTED",
        actorId: actor.id,
        ipAddress: clientIp,
        reason: `Exported ${report.rows.length} of ${report.totalAvailable} matching rows of ${report.type} report as ${parsed.format.toUpperCase()}`,
      },
    });

    const commonExportHeaders = {
      "X-Content-Type-Options": "nosniff",
      "X-Report-Total-Available": String(report.totalAvailable),
      "X-Report-Row-Limit": String(report.rowLimit),
      "X-Report-Truncated": report.isTruncated ? "true" : "false",
    };

    if (parsed.format === "csv") {
      const buf = buildCsvBuffer(report.columns, report.rows);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${baseName}.csv"`,
          ...commonExportHeaders,
        },
      });
    }

    if (parsed.format === "xlsx") {
      const buf = await buildXlsxBuffer({
        title: report.title,
        subtitle: report.subtitle,
        sheetName: report.type,
        headers: report.columns,
        rows: report.rows,
      });
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${baseName}.xlsx"`,
          ...commonExportHeaders,
        },
      });
    }

    const pdfBuf = buildPdfBuffer({
      title: report.title,
      subtitle: report.subtitle,
      headers: report.columns,
      rows: report.rows,
    });
    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${baseName}.pdf"`,
        ...commonExportHeaders,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
