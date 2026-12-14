import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const TRANSIENT_CODES = new Set([
  "P1001",
  "P1008",
  "P1017",
  "P2024",
  "P2028",
  "P2034",
]);

function isTransientDbError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (TRANSIENT_CODES.has(error.code)) return true;
    const msg = error.message.toLowerCase();
    return msg.includes("40001") || msg.includes("40p01") || msg.includes("deadlock");
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("transaction already closed") ||
      msg.includes("unable to start a transaction in the given time") ||
      msg.includes("timed out fetching a new connection from the connection pool")
    );
  }
  return false;
}

/**
 * Shared Neon/Serverless interactive transaction helper for TQM, RBAC, Admin,
 * and portal operations. Uses generous pooler timeouts and retries strictly on
 * pre-commit transient connectivity/timeout errors — never business/validation errors.
 */
export async function runReliableTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number; maxAttempts?: number },
): Promise<T> {
  const maxWait = options?.maxWait ?? 10_000;
  const timeout = options?.timeout ?? 20_000;
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(fn, { maxWait, timeout });
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isTransientDbError(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 75));
    }
  }
  throw lastError;
}
