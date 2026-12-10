import { ArrowRight, Building2, CheckCircle2, Database, Layers, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROLE_META, ROLE_PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function WorkspaceOverviewPage() {
  const actor = await requireAuth();

  const [userCount, warehouseCount, categoryCount, supplierCount, settings] =
    await Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.warehouse.count({ where: { isActive: true } }),
      prisma.category.count(),
      prisma.supplier.count({ where: { status: "ACTIVE" } }),
      prisma.systemSetting.findUnique({ where: { id: "GLOBAL" } }),
    ]);

  const roleMeta = ROLE_META[actor.role];
  const permissions = Array.from(ROLE_PERMISSIONS[actor.role]);

  const statCards = [
    { label: "Active System Users", value: userCount, icon: Users },
    { label: "Active Warehouses", value: warehouseCount, icon: Building2 },
    { label: "Product Categories", value: categoryCount, icon: Layers },
    { label: "Active Suppliers", value: supplierCount, icon: Database },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Neon PostgreSQL Connected
            </span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${roleMeta.badgeClass}`}>
              {roleMeta.label}
            </span>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome, {actor.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {roleMeta.summary}
          </p>
        </div>

        {actor.role === "ADMIN" && (
          <Link
            href="/admin"
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Open Admin &amp; RBAC Console</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="h-4 w-4" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Global Governance Thresholds
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Enforced server-side across adjustment and approval workflows.
          </p>
          <dl className="mt-4 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-600 dark:text-slate-400">Default Currency</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">
                {settings?.currencyCode ?? "INR"} ({settings?.currencySymbol ?? "₹"})
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-600 dark:text-slate-400">
                Adjustment Quantity Threshold (Admin Required Above)
              </dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {settings?.adjustmentQtyThreshold ?? 25} units
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-600 dark:text-slate-400">
                Adjustment Value Threshold (Admin Required Above)
              </dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {settings?.currencySymbol ?? "₹"}
                {Number(settings?.adjustmentValueThreshold ?? 10000).toLocaleString("en-IN")}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Active Server-Side Permissions ({permissions.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Verified on every request alongside DB active-status and tokenVersion checks.
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {permissions.map((perm) => (
              <span
                key={perm}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {perm}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
