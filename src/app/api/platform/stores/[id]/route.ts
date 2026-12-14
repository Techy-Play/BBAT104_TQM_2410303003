import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateStoreStatusSchema } from "@/lib/validations";
import { runReliableTransaction } from "@/server/db-tx";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.PLATFORM_STORES_MANAGE, {
      resource: "PATCH /api/platform/stores/[id]",
    });

    const ipAddress = getClientIp(request.headers);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateStoreStatusSchema.parse(body);

    const existing = await prisma.store.findUnique({
      where: { id },
      select: { id: true, code: true, name: true, status: true },
    });

    if (!existing) {
      return jsonError("Store not found.", 404);
    }

    const updated = await runReliableTransaction(async (tx) => {
      const store = await tx.store.update({
        where: { id },
        data: { status: parsed.status },
      });

      if (parsed.status === "SUSPENDED") {
        // Immediately revoke active store-staff JWT sessions when suspending a store
        await tx.user.updateMany({
          where: { storeId: id, role: { not: "SUPER_ADMIN" } },
          data: { tokenVersion: { increment: 1 } },
        });
      }

      await tx.auditLog.create({
        data: {
          storeId: id,
          entityType: "Store",
          entityId: id,
          action: parsed.status === "SUSPENDED" ? "STORE_SUSPENDED" : "STORE_REACTIVATED",
          actorId: actor.id,
          ipAddress,
          reason:
            parsed.reason ||
            `${parsed.status === "SUSPENDED" ? "Suspended" : "Reactivated"} store ${existing.code}`,
        },
      });

      return store;
    });

    return NextResponse.json({
      store: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
