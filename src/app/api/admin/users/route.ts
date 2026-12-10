import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import { createUserSchema, handleApiError, jsonError } from "@/lib/validations";

export async function GET() {
  try {
    await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, { resource: "GET /api/admin/users" });

    const users = await prisma.user.findMany({
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        tokenVersion: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ users });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "POST /api/admin/users",
    });

    const limit = checkRateLimit(`admin-user-create:${actor.id}`, 20, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many user creation requests. Please try again shortly.", 429);
    }

    const body = await request.json();
    const parsed = createUserSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { email: parsed.email },
      select: { id: true },
    });
    if (existing) {
      return jsonError("A user with this email already exists.", 409);
    }

    const passwordHash = await bcrypt.hash(parsed.password, 10);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: parsed.name,
          email: parsed.email,
          passwordHash,
          role: parsed.role,
          isActive: parsed.isActive,
          tokenVersion: 1,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          tokenVersion: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "User",
          entityId: user.id,
          action: "USER_CREATE",
          actorId: actor.id,
          reason: `Created user ${user.email} with role ${user.role}`,
          afterJson: {
            email: user.email,
            name: user.name,
            role: user.role,
            isActive: user.isActive,
          },
        },
      });

      return user;
    });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
