import { ArrowLeftRight, ArrowRight, Building2, CheckCircle2, FileBarChart2, Gauge, Layers, Package, PackageCheck, ShieldCheck, ShoppingCart, Sparkles, Truck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardAnalytics } from "@/components/dashboard-analytics";
import { DashboardQuickSearchCard } from "@/components/dashboard-quick-search-card";
import { AuthError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROLE_META, ROLE_PERMISSIONS } from "@/lib/rbac";
import { getDashboardAnalytics } from "@/server/analytics";

export const dynamic = "force-dynamic";

export default async function WorkspaceOverviewPage() {
  let actor;
  try {
    actor = await requireAuth();
  } catch (error) {
    if (error instanceof AuthError) redirect("/login");
    throw error;
  }

  const [productCount, pendingPoCount, dispatTransferItems, settings, productRows, analytics] =
    await Promise.all([
      prisma.product.count({ where: { status: "ACTIVE" } }),
      prisma.purchaseOrder.count({
        where: { status: { in: ["PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED"] } },
      }),
      prisma.stockTransferItem.findMany({
        where: { transfer: { status: "DISPATCHED" } },
        select: {
          dispatchedQty: true,
          receivedQty: true,
          transitLossQty: true,
          product: { select: { weightedAvgCost: true } },
        },
      }),
      prisma.systemSetting.findUnique({ where: { id: "GLOBAL" } }),
      prisma.product.findMany({
        where: { status: "ACTIVE" },
        select: {
          minStockLevel: true,
          weightedAvgCost: true,
          stockBalances: { select: { quantityOnHand: true } },
        },
      }),
      getDashboardAnalytics(),
    ]);

  let totalValuation = 0;
  let lowStockCount = 0;
  for (const p of productRows) {
    const qty = p.stockBalances.reduce((s, b) => s + b.quantityOnHand, 0);
    totalValuation += qty * Number(p.weightedAvgCost);
    if (qty <= p.minStockLevel) {
      lowStockCount += 1;
    }
  }

  let inTransitValuation = 0;
  for (const it of dispatTransferItems) {
    const qty = Math.max(0, it.dispatchedQty - it.receivedQty - it.transitLossQty);
    inTransitValuation += qty * Number(it.product.weightedAvgCost);
  }

  const sym = settings?.currencySymbol ?? "₹";
  const roleMeta = ROLE_META[actor.role];
  const permissions = Array.from(ROLE_PERMISSIONS[actor.role]);

  const statCards = [
    { label: "Active Products", value: String(productCount), icon: Package },
    {
      label: "On-Hand Stock Valuation",
      value: `${sym}${totalValuation.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
      icon: Layers,
    },
    {
      label: "In-Transit Stock Valuation",
      value: `${sym}${inTransitValuation.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
      icon: Truck,
    },
    {
      label: `Open POs / Low Stock (${lowStockCount})`,
      value: String(pendingPoCount),
      icon: Building2,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--card)] p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Neon PostgreSQL Connected
            </span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${roleMeta.badgeClass}`}>
              {roleMeta.label}
            </span>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-[var(--foreground)]">
            Welcome, {actor.name}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {roleMeta.summary}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <Package className="h-3.5 w-3.5" />
            <span>Products</span>
          </Link>
          <Link
            href="/purchases"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            <span>Purchases</span>
          </Link>
          <Link
            href="/receiving"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>Receiving</span>
          </Link>
          <Link
            href="/inventory"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Inventory Ops</span>
          </Link>
          <Link
            href="/benchmarks"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <Gauge className="h-3.5 w-3.5" />
            <span>Q13 Benchmarks</span>
          </Link>
          <Link
            href="/reports"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <FileBarChart2 className="h-3.5 w-3.5" />
            <span>Reports</span>
          </Link>
          <Link
            href="/tqm"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>TQM Hub</span>
          </Link>
          {actor.role === "ADMIN" && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-3.5 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Admin Console</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      <DashboardQuickSearchCard />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
            >
              <div className="flex items-center justify-between text-[var(--muted-foreground)]">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="h-4 w-4" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-[var(--foreground)]">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      <DashboardAnalytics analytics={analytics} currencySymbol={sym} />

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-6">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Global Governance Thresholds
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Enforced server-side across adjustment and approval workflows.
          </p>
          <dl className="mt-4 divide-y divide-[var(--border)] text-sm">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[var(--muted-foreground)]">Default Currency</dt>
              <dd className="font-medium text-[var(--foreground)]">
                {settings?.currencyCode ?? "INR"} ({settings?.currencySymbol ?? "₹"})
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[var(--muted-foreground)]">
                Adjustment Quantity Threshold (Admin Required Above)
              </dt>
              <dd className="font-mono font-medium text-[var(--foreground)]">
                {settings?.adjustmentQtyThreshold ?? 25} units
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[var(--muted-foreground)]">
                Adjustment Value Threshold (Admin Required Above)
              </dt>
              <dd className="font-mono font-medium text-[var(--foreground)]">
                {settings?.currencySymbol ?? "₹"}
                {Number(settings?.adjustmentValueThreshold ?? 10000).toLocaleString("en-IN")}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-6">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Active Server-Side Permissions ({permissions.length})
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Verified on every request alongside DB active-status and tokenVersion checks.
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {permissions.map((perm) => (
              <span
                key={perm}
                className="rounded border border-[var(--border)] bg-[var(--secondary)] px-2 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)]"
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
