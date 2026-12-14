import type { Role } from "@prisma/client";
import type { NextAuthConfig } from "next-auth";

export const authConfig: NextAuthConfig = {
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 8 * 60 * 60, // 8-hour shift session
  },
  trustHost: true,
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.userId = user.id ?? "";
        token.role = user.role;
        token.username = user.username ?? null;
        token.customRoleId = user.customRoleId ?? null;
        token.tokenVersion = user.tokenVersion;
        token.mustChangePassword = Boolean(user.mustChangePassword);
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.userId) {
        session.user.id = token.userId;
        session.user.role = token.role as Role;
        session.user.username = (token.username as string | null) ?? null;
        session.user.customRoleId = (token.customRoleId as string | null) ?? null;
        session.user.tokenVersion = Number(token.tokenVersion ?? 1);
        session.user.mustChangePassword = Boolean(token.mustChangePassword);
      }
      return session;
    },
  },
};
