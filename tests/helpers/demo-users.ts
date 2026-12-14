import type { Role } from "@prisma/client";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { prisma } from "@/lib/prisma";

/**
 * Resolves a seeded demonstration user by role using both current DEMO_ACCOUNTS
 * email and username so integration suites work identically on fresh CI databases
 * and pre-existing environments.
 */
export async function findDemoUserOrThrow(role: Role) {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!account) {
    throw new Error(`No DEMO_ACCOUNTS definition found for role ${role}`);
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: account.email }, { username: account.username }],
    },
  });

  if (!user) {
    throw new Error(
      `Seeded demo user not found for role ${role} (email=${account.email}, username=${account.username})`,
    );
  }

  return user;
}
