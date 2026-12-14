import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, updateSystemSettingsSchema } from "@/lib/validations";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/admin/settings" });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const settingId = storeId ? `STORE_${storeId}` : "GLOBAL";

    const settings = await prisma.systemSetting.upsert({
      where: { id: settingId },
      update: {},
      create: {
        id: settingId,
        ...(storeId ? { storeId } : {}),
        currencyCode: "INR",
        currencySymbol: "₹",
        adjustmentQtyThreshold: 25,
        adjustmentValueThreshold: 10000.0,
        issueQtyThreshold: 25,
        issueValueThreshold: 10000.0,
      },
    });

    return NextResponse.json({
      settings: {
        ...settings,
        adjustmentValueThreshold: Number(settings.adjustmentValueThreshold),
        issueValueThreshold: Number(settings.issueValueThreshold),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_SETTINGS_MANAGE, {
      resource: "PATCH /api/admin/settings",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const settingId = storeId ? `STORE_${storeId}` : "GLOBAL";

    const body = await request.json();
    const parsed = updateSystemSettingsSchema.parse(body);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.systemSetting.findUnique({ where: { id: settingId } });

      const next = await tx.systemSetting.upsert({
        where: { id: settingId },
        update: {
          currencyCode: parsed.currencyCode,
          currencySymbol: parsed.currencySymbol,
          adjustmentQtyThreshold: parsed.adjustmentQtyThreshold,
          adjustmentValueThreshold: parsed.adjustmentValueThreshold,
          ...(parsed.issueQtyThreshold !== undefined
            ? { issueQtyThreshold: parsed.issueQtyThreshold }
            : {}),
          ...(parsed.issueValueThreshold !== undefined
            ? { issueValueThreshold: parsed.issueValueThreshold }
            : {}),
          updatedById: actor.id,
        },
        create: {
          id: settingId,
          ...(storeId ? { storeId } : {}),
          currencyCode: parsed.currencyCode,
          currencySymbol: parsed.currencySymbol,
          adjustmentQtyThreshold: parsed.adjustmentQtyThreshold,
          adjustmentValueThreshold: parsed.adjustmentValueThreshold,
          issueQtyThreshold: parsed.issueQtyThreshold ?? 25,
          issueValueThreshold: parsed.issueValueThreshold ?? 10000.0,
          updatedById: actor.id,
        },
      });

      if (storeId) {
        await tx.store.update({
          where: { id: storeId },
          data: {
            currencyCode: parsed.currencyCode,
            currencySymbol: parsed.currencySymbol,
            adjustmentQtyThreshold: parsed.adjustmentQtyThreshold,
            adjustmentValueThreshold: parsed.adjustmentValueThreshold,
            ...(parsed.issueQtyThreshold !== undefined
              ? { issueQtyThreshold: parsed.issueQtyThreshold }
              : {}),
            ...(parsed.issueValueThreshold !== undefined
              ? { issueValueThreshold: parsed.issueValueThreshold }
              : {}),
          },
        });
      }

      await tx.auditLog.create({
        data: {
          storeId,
          entityType: "SystemSetting",
          entityId: settingId,
          action: "SETTINGS_UPDATE",
          actorId: actor.id,
          reason: "Updated currency or approval thresholds",
          beforeJson: existing
            ? {
                currencyCode: existing.currencyCode,
                currencySymbol: existing.currencySymbol,
                adjustmentQtyThreshold: existing.adjustmentQtyThreshold,
                adjustmentValueThreshold: Number(existing.adjustmentValueThreshold),
                issueQtyThreshold: existing.issueQtyThreshold,
                issueValueThreshold: Number(existing.issueValueThreshold),
              }
            : undefined,
          afterJson: {
            currencyCode: next.currencyCode,
            currencySymbol: next.currencySymbol,
            adjustmentQtyThreshold: next.adjustmentQtyThreshold,
            adjustmentValueThreshold: Number(next.adjustmentValueThreshold),
            issueQtyThreshold: next.issueQtyThreshold,
            issueValueThreshold: Number(next.issueValueThreshold),
          },
        },
      });

      return next;
    });

    return NextResponse.json({
      settings: {
        ...updated,
        adjustmentValueThreshold: Number(updated.adjustmentValueThreshold),
        issueValueThreshold: Number(updated.issueValueThreshold),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
