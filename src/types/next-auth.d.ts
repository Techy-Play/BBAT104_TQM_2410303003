import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface User {
    role: Role;
    username?: string | null;
    customRoleId?: string | null;
    tokenVersion: number;
    mustChangePassword?: boolean;
  }

  interface Session {
    user: {
      id: string;
      role: Role;
      username?: string | null;
      customRoleId?: string | null;
      tokenVersion: number;
      mustChangePassword?: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId: string;
    role: Role;
    username?: string | null;
    customRoleId?: string | null;
    tokenVersion: number;
    mustChangePassword?: boolean;
  }
}
