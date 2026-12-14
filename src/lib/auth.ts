import type { Role, StoreStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/lib/auth.config";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  assertRecordStore,
  AuthError,
  ForbiddenError,
  hasPermission,
  requireStoreScope,
  type Permission,
} from "@/lib/rbac";
import { loginSchema } from "@/lib/validations";
import { resolveEffectiveAccess } from "@/server/rbac-service";

export { assertRecordStore, AuthError, ForbiddenError, requireStoreScope };

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Username or Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(rawCredentials, request) {
        const parsed = loginSchema.safeParse(rawCredentials);
        if (!parsed.success) {
          return null;
        }

        const identifier = parsed.data.email;
        const { password } = parsed.data;
        const clientIp =
          request instanceof Request ? getClientIp(request.headers) : "unknown";
        const [idLimit, ipLimit] = await Promise.all([
          checkDistributedRateLimit(`login:id:${identifier}`, 20, 5 * 60 * 1000),
          checkDistributedRateLimit(`login:ip:${clientIp}`, 40, 5 * 60 * 1000),
        ]);
        if (!idLimit.allowed || !ipLimit.allowed) {
          return null;
        }

        const user = await prisma.user.findFirst({
          where: {
            OR: [{ email: identifier }, { username: identifier }],
          },
          select: {
            id: true,
            email: true,
            username: true,
            name: true,
            passwordHash: true,
            role: true,
            customRoleId: true,
            isActive: true,
            mustChangePassword: true,
            tokenVersion: true,
            customRole: { select: { isActive: true } },
          },
        });

        if (!user || !user.isActive) {
          return null;
        }
        if (user.customRole && !user.customRole.isActive) {
          return null;
        }

        const passwordMatch = await bcrypt.compare(password, user.passwordHash);
        if (!passwordMatch) {
          return null;
        }

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        return {
          id: user.id,
          email: user.email,
          username: user.username,
          name: user.name,
          role: user.role,
          customRoleId: user.customRoleId,
          mustChangePassword: user.mustChangePassword,
          tokenVersion: user.tokenVersion,
        };
      },
    }),
  ],
});

export interface AuthenticatedActor {
  id: string;
  email: string;
  username: string | null;
  name: string;
  department: string | null;
  role: Role;
  customRoleId: string | null;
  storeId: string | null;
  storeCode: string | null;
  storeName: string | null;
  storeStatus: StoreStatus | null;
  isSuperAdmin: boolean;
  supplierId: string | null;
  roleLabel: string;
  roleCode: string;
  defaultRoute: string;
  permissions: Permission[];
  isActive: boolean;
  mustChangePassword: boolean;
  tokenVersion: number;
}

/**
 * Verifies JWT session against live database state (isActive + tokenVersion + CustomRole.isActive)
 * and enforces live DB permissions with AuditLog recording on denial.
 */
export async function requireAuth(
  requiredPermission?: Permission | Permission[],
  contextMeta?: { resource?: string; allowPendingPasswordReset?: boolean },
): Promise<AuthenticatedActor> {
  const session = await auth();
  if (!session?.user?.id) {
    throw new AuthError("Authentication required.");
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      username: true,
      name: true,
      department: true,
      role: true,
      customRoleId: true,
      storeId: true,
      store: {
        select: { id: true, code: true, name: true, status: true },
      },
      supplierId: true,
      isActive: true,
      mustChangePassword: true,
      tokenVersion: true,
    },
  });

  if (!dbUser || !dbUser.isActive) {
    throw new AuthError("Account is inactive or no longer exists.");
  }

  if (dbUser.tokenVersion !== session.user.tokenVersion) {
    throw new AuthError("Session has been revoked due to account or role updates. Please sign in again.");
  }

  const effective = await resolveEffectiveAccess({
    id: dbUser.id,
    role: dbUser.role,
    customRoleId: dbUser.customRoleId,
  });

  if (!effective.roleActive) {
    throw new AuthError("Your assigned role is currently deactivated.");
  }

  const isSuperAdmin = dbUser.role === "SUPER_ADMIN";
  if (!isSuperAdmin && dbUser.store?.status === "SUSPENDED") {
    throw new ForbiddenError(
      `Store "${dbUser.store.name}" (${dbUser.store.code}) is currently suspended. Contact Platform Super Admin.`,
    );
  }

  if (dbUser.mustChangePassword && !contextMeta?.allowPendingPasswordReset) {
    await prisma.auditLog.create({
      data: {
        entityType: "SECURITY",
        entityId: dbUser.id,
        action: "AUTH_DENIED",
        actorId: dbUser.id,
        reason: `Pending mandatory first-login password change blocked access${contextMeta?.resource ? ` to ${contextMeta.resource}` : ""}`,
      },
    });
    throw new ForbiddenError(
      "Password update required on first login before accessing StockFlow operations.",
    );
  }

  if (requiredPermission) {
    const requiredList = Array.isArray(requiredPermission)
      ? requiredPermission
      : [requiredPermission];
    const allowed = requiredList.some((perm) =>
      hasPermission(dbUser.role, perm, effective.permissionSet),
    );
    if (!allowed) {
      await prisma.auditLog.create({
        data: {
          entityType: "SECURITY",
          entityId: dbUser.id,
          action: "AUTH_DENIED",
          actorId: dbUser.id,
          reason: `Role ${effective.roleCode} denied permission ${requiredList.join(" | ")}${contextMeta?.resource ? ` on ${contextMeta.resource}` : ""}`,
        },
      });
      throw new ForbiddenError(
        `Access denied: ${effective.roleLabel} lacks ${requiredList.join(" or ")} permission.`,
      );
    }
  }

  return {
    id: dbUser.id,
    email: dbUser.email,
    username: dbUser.username,
    name: dbUser.name,
    department: dbUser.department,
    role: dbUser.role,
    customRoleId: dbUser.customRoleId,
    storeId: dbUser.storeId,
    storeCode: dbUser.store?.code ?? null,
    storeName: dbUser.store?.name ?? null,
    storeStatus: dbUser.store?.status ?? null,
    isSuperAdmin,
    supplierId: dbUser.supplierId,
    roleLabel: effective.roleLabel,
    roleCode: effective.roleCode,
    defaultRoute: effective.defaultRoute,
    permissions: effective.permissions,
    isActive: dbUser.isActive,
    mustChangePassword: dbUser.mustChangePassword,
    tokenVersion: dbUser.tokenVersion,
  };
}
