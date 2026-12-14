import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { changeOwnPasswordSchema, handleApiError, jsonError } from "@/lib/validations";
import { runReliableTransaction } from "@/server/db-tx";

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(undefined, {
      resource: "POST /api/account/password",
      allowPendingPasswordReset: true,
    });
    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`pwd-change:${actor.id}`, 10, 5 * 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many password change attempts. Please wait shortly.", 429);
    }

    const body = await request.json();
    const parsed = changeOwnPasswordSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { passwordHash: true },
    });
    if (!existing) {
      return jsonError("User account not found.", 404);
    }

    const matches = await bcrypt.compare(parsed.currentPassword, existing.passwordHash);
    if (!matches) {
      return jsonError("Current password is incorrect.", 400);
    }

    const passwordHash = await bcrypt.hash(parsed.newPassword, 10);
    await runReliableTransaction(async (tx) => {
      await tx.user.update({
        where: { id: actor.id },
        data: {
          passwordHash,
          mustChangePassword: false,
          tokenVersion: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          entityType: "User",
          entityId: actor.id,
          action: "PASSWORD_CHANGED_SELF",
          actorId: actor.id,
          ipAddress,
          reason: "User completed password update",
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
