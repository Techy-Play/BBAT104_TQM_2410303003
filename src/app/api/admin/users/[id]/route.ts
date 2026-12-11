import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateUserSchema } from "@/lib/validations";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "PATCH /api/admin/users/[id]",
    });

    const limit = checkRateLimit(`admin-user-update:${actor.id}`, 30, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Rate limit exceeded. Please wait before modifying users again.", 429);
    }

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateUserSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        tokenVersion: true,
      },
    });

    if (!existing) {
      return jsonError("User not found.", 404);
    }

    // Prevent an Admin from deactivating or demoting themselves and locking out admin access
    if (actor.id === id) {
      if (parsed.isActive === false) {
        return jsonError("You cannot deactivate your own active administrator account.", 400);
      }
      if (parsed.role && parsed.role !== existing.role) {
        return jsonError("You cannot change your own role.", 400);
      }
    }

    const shouldBumpTokenVersion =
      Boolean(parsed.revokeSessions) ||
      (parsed.isActive !== undefined && parsed.isActive !== existing.isActive) ||
      (parsed.role !== undefined && parsed.role !== existing.role) ||
      Boolean(parsed.newPassword);

    const passwordHash = parsed.newPassword
      ? await bcrypt.hash(parsed.newPassword, 10)
      : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.role !== undefined ? { role: parsed.role } : {}),
          ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
          ...(passwordHash !== undefined ? { passwordHash } : {}),
          ...(shouldBumpTokenVersion ? { tokenVersion: { increment: 1 } } : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          tokenVersion: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "User",
          entityId: user.id,
          action: shouldBumpTokenVersion ? "USER_UPDATE_AND_REVOKE" : "USER_UPDATE",
          actorId: actor.id,
          reason: parsed.revokeSessions
            ? "Explicit session revocation"
            : "Administrator account update",
          beforeJson: {
            name: existing.name,
            role: existing.role,
            isActive: existing.isActive,
            tokenVersion: existing.tokenVersion,
          },
          afterJson: {
            name: user.name,
            role: user.role,
            isActive: user.isActive,
            tokenVersion: user.tokenVersion,
            passwordReset: Boolean(parsed.newPassword),
          },
        },
      });

      return user;
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
