import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminConsole } from "@/components/admin-console";
import { AuthError, ForbiddenError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.ADMIN_USERS_MANAGE, {
      resource: "PAGE /admin",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/login");
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto max-w-xl rounded-xl border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-slate-900">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            403 — Administrator Access Required
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {error.message} This unauthorized access attempt has been recorded in the audit log.
          </p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900"
          >
            Return to Workspace Overview
          </Link>
        </div>
      );
    }
    throw error;
  }

  const [users, settings, logs] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        tokenVersion: true,
        createdAt: true,
      },
    }),
    prisma.systemSetting.upsert({
      where: { id: "GLOBAL" },
      update: {},
      create: {
        id: "GLOBAL",
        currencyCode: "INR",
        currencySymbol: "₹",
        adjustmentQtyThreshold: 25,
        adjustmentValueThreshold: 10000.0,
        issueQtyThreshold: 25,
        issueValueThreshold: 10000.0,
      },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        entityType: true,
        entityId: true,
        action: true,
        reason: true,
        createdAt: true,
        actor: {
          select: {
            name: true,
            email: true,
            role: true,
          },
        },
      },
    }),
  ]);

  return (
    <AdminConsole
      currentUserId={actor.id}
      initialUsers={users.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() }))}
      initialSettings={{
        currencyCode: settings.currencyCode,
        currencySymbol: settings.currencySymbol,
        adjustmentQtyThreshold: settings.adjustmentQtyThreshold,
        adjustmentValueThreshold: Number(settings.adjustmentValueThreshold),
        issueQtyThreshold: settings.issueQtyThreshold,
        issueValueThreshold: Number(settings.issueValueThreshold),
      }}
      initialLogs={logs.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() }))}
    />
  );
}
