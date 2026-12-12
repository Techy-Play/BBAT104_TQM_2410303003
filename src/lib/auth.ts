import type { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/lib/auth.config";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  AuthError,
  ForbiddenError,
  hasPermission,
  type Permission,
} from "@/lib/rbac";
import { loginSchema } from "@/lib/validations";

export { AuthError, ForbiddenError };

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(rawCredentials, request) {
        const parsed = loginSchema.safeParse(rawCredentials);
        if (!parsed.success) {
          return null;
        }

        const { email, password } = parsed.data;
        const clientIp =
          request instanceof Request ? getClientIp(request.headers) : "unknown";
        const [emailLimit, ipLimit] = await Promise.all([
          checkDistributedRateLimit(`login:email:${email}`, 20, 5 * 60 * 1000),
          checkDistributedRateLimit(`login:ip:${clientIp}`, 40, 5 * 60 * 1000),
        ]);
        if (!emailLimit.allowed || !ipLimit.allowed) {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email },
          select: {
            id: true,
            email: true,
            name: true,
            passwordHash: true,
            role: true,
            isActive: true,
            tokenVersion: true,
          },
        });

        if (!user || !user.isActive) {
          return null;
        }

        const passwordMatch = await bcrypt.compare(password, user.passwordHash);
        if (!passwordMatch) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          tokenVersion: user.tokenVersion,
        };
      },
    }),
  ],
});

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  tokenVersion: number;
}

/**
 * Verifies JWT session against live database state (isActive + tokenVersion)
 * and enforces server-side RBAC permissions with AuditLog recording on denial.
 */
export async function requireAuth(
  requiredPermission?: Permission,
  contextMeta?: { resource?: string },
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
      name: true,
      role: true,
      isActive: true,
      tokenVersion: true,
    },
  });

  if (!dbUser || !dbUser.isActive) {
    throw new AuthError("Account is inactive or no longer exists.");
  }

  if (dbUser.tokenVersion !== session.user.tokenVersion) {
    throw new AuthError("Session has been revoked. Please sign in again.");
  }

  if (requiredPermission && !hasPermission(dbUser.role, requiredPermission)) {
    await prisma.auditLog.create({
      data: {
        entityType: "SECURITY",
        entityId: dbUser.id,
        action: "AUTH_DENIED",
        actorId: dbUser.id,
        reason: `Role ${dbUser.role} denied permission ${requiredPermission}${contextMeta?.resource ? ` on ${contextMeta.resource}` : ""}`,
      },
    });
    throw new ForbiddenError(
      `Access denied: ${dbUser.role} lacks ${requiredPermission} permission.`,
    );
  }

  return dbUser;
}
