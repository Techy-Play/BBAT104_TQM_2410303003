import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  FileBarChart2,
  Gauge,
  Layers,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardAnalytics } from "@/components/dashboard-analytics";
import { DashboardQuickSearchCard } from "@/components/dashboard-quick-search-card";
import { AuthError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS, ROLE_META } from "@/lib/rbac";
import { getDashboardAnalytics } from "@/server/analytics";

export const dynamic = "force-dynamic";

export default async function WorkspaceOverviewPage() {
  let actor;
  try {
    actor = await requireAuth();
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    throw error;
  }

  const permSet = new Set<string>(actor.permissions);
  const can = (...perms: string[]) => perms.some((p) => permSet.has(p));

  // Isolated portals & roles without Dashboard access land cleanly on their authorized portal
  if (!can(PERMISSIONS.DASHBOARD_VIEW)) {
    if (can(PERMISSIONS.CUSTOMER_PORTAL_VIEW)) redirect("/customer");
    if (can(PERMISSIONS.SUPPLIER_PORTAL_VIEW)) redirect("/supplier");
    if (can(PERMISSIONS.POS_ACCESS)) redirect("/pos");
    if (actor.defaultRoute && actor.defaultRoute !== "/") redirect(actor.defaultRoute);
  }
  if (actor.isSuperAdmin) {
    redirect("/platform");
  }

  const storeId = requireStoreScope(actor);
  const canSeeInventory = can(
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.PRODUCT_VIEW,
    PERMISSIONS.GRN_RECEIVE,
  );
  const canSeeProcurement = can(PERMISSIONS.PURCHASING_VIEW, PERMISSIONS.PO_APPROVE);
  const canQuickSearch = can(PERMISSIONS.SEARCH_AND_BENCHMARK);

  const [productCount, pendingPoCount, dispatTransferItems, settings, productRows, analytics] =
    await Promise.all([
      canSeeInventory
        ? prisma.product.count({ where: { storeId, status: "ACTIVE" } })
        : Promise.resolve(0),
      canSeeProcurement
        ? prisma.purchaseOrder.count({
            where: { storeId, status: { in: ["PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED"] } },
          })
        : Promise.resolve(0),
      canSeeInventory
        ? prisma.stockTransferItem.findMany({
            where: { transfer: { storeId, status: "DISPATCHED" } },
            select: {
              dispatchedQty: true,
              receivedQty: true,
              transitLossQty: true,
              product: { select: { weightedAvgCost: true } },
            },
          })
        : Promise.resolve([]),
      getStoreSettings(storeId),
      canSeeInventory
        ? prisma.product.findMany({
            where: { storeId, status: "ACTIVE" },
            select: {
              minStockLevel: true,
              weightedAvgCost: true,
              stockBalances: { select: { quantityOnHand: true } },
            },
          })
        : Promise.resolve([]),
      canSeeInventory ? getDashboardAnalytics(storeId) : Promise.resolve(null),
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
  const roleMeta = ROLE_META[actor.role] ?? ROLE_META.CUSTOM;

  const statCards = [
    ...(canSeeInventory
      ? [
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
        ]
      : []),
    ...(canSeeProcurement
      ? [
          {
            label: `Open POs / Low Stock (${lowStockCount})`,
            value: String(pendingPoCount),
            icon: Building2,
          },
        ]
      : []),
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
              {actor.roleLabel}
            </span>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-[var(--foreground)]">
            Welcome, {actor.name}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {actor.roleCode === actor.role ? roleMeta.summary : `Dynamic Role (${actor.permissions.length} authorized permissions)`}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {can(PERMISSIONS.POS_ACCESS) && (
            <Link
              href="/pos"
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>Open POS Terminal</span>
            </Link>
          )}
          {can(PERMISSIONS.PRODUCT_VIEW) && (
            <Link
              href="/products"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <Package className="h-3.5 w-3.5" />
              <span>Products</span>
            </Link>
          )}
          {can(PERMISSIONS.PURCHASING_VIEW, PERMISSIONS.PR_CREATE) && (
            <Link
              href="/purchases"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              <span>Purchases</span>
            </Link>
          )}
          {can(PERMISSIONS.GRN_RECEIVE, PERMISSIONS.GRN_VERIFY_DISCREPANCY) && (
            <Link
              href="/receiving"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <PackageCheck className="h-3.5 w-3.5" />
              <span>Receiving</span>
            </Link>
          )}
          {can(PERMISSIONS.INVENTORY_VIEW, PERMISSIONS.ISSUE_CREATE) && (
            <Link
              href="/inventory"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>Inventory Ops</span>
            </Link>
          )}
          {can(PERMISSIONS.CUSTOMER_ORDER_MANAGE) && (
            <Link
              href="/customer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>B2B Orders</span>
            </Link>
          )}
          {can(PERMISSIONS.SEARCH_AND_BENCHMARK) && (
            <Link
              href="/benchmarks"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>Q13 Benchmarks</span>
            </Link>
          )}
          {can(PERMISSIONS.REPORTS_VIEW) && (
            <Link
              href="/reports"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <FileBarChart2 className="h-3.5 w-3.5" />
              <span>Reports</span>
            </Link>
          )}
          {actor.isSuperAdmin && can(PERMISSIONS.TQM_VIEW) && (
            <Link
              href="/tqm"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>TQM Hub</span>
            </Link>
          )}
          {can(PERMISSIONS.ADMIN_USERS_MANAGE, PERMISSIONS.ADMIN_ROLES_MANAGE, PERMISSIONS.ADMIN_AUDIT_VIEW) && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--primary)] px-3 py-2 text-xs font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{can(PERMISSIONS.ADMIN_USERS_MANAGE) ? "Admin & RBAC" : "Audit Logs"}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {canQuickSearch && <DashboardQuickSearchCard />}

      {statCards.length > 0 && (
        <div className={`grid gap-4 sm:grid-cols-2 ${statCards.length >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[var(--muted-foreground)]">
                  <span>{card.label}</span>
                  <Icon className="h-4 w-4 text-[var(--muted-foreground)]" />
                </div>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[var(--foreground)]">
                  {card.value}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {analytics && (
        <DashboardAnalytics
          analytics={analytics}
          currencySymbol={sym}
        />
      )}

      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Authorized Effective Permissions ({actor.permissions.length})
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Enforced dynamically across UI visibility and server endpoints for {actor.roleLabel}.
            </p>
          </div>
          {can(PERMISSIONS.REPORTS_VIEW) && (
            <Link
              href="/reports"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--foreground)] hover:underline"
            >
              <span>View Operational Reports</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {actor.permissions.map((perm) => (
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
  );
}
