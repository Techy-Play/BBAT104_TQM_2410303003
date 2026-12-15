"use client";

import type { Role } from "@prisma/client";
import {
  ArrowLeftRight,
  Building2,
  CreditCard,
  FileBarChart2,
  Gauge,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquareWarning,
  Moon,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Sun,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { clearAllDeviceCache } from "@/lib/device-cache";
import { useAppUi } from "@/components/providers";
import {
  ConnectivityBadge,
  InstallPwaButton,
  PwaWorkspaceBanners,
} from "@/components/pwa-controls";
import { NotificationBell } from "@/components/notification-bell";
import { QuickSearch } from "@/components/quick-search";
import { LoadingButton } from "@/components/ui/loading";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PERMISSIONS, ROLE_META } from "@/lib/rbac";

interface AppShellProps {
  user: {
    id: string;
    name: string;
    email: string;
    username?: string | null;
    role: Role;
    roleLabel: string;
    defaultRoute: string;
    permissions: string[];
    mustChangePassword?: boolean;
  };
  children: React.ReactNode;
}

interface NavGroupSpec {
  label: string;
  items: Array<{
    label: string;
    href: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }>;
}

function AppSidebarInner({
  user,
  pathname,
  signingOut,
  onSignOut,
}: {
  user: AppShellProps["user"];
  pathname: string;
  signingOut: boolean;
  onSignOut: () => void;
}) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const isCollapsed = !isMobile && state === "collapsed";
  const roleMeta = ROLE_META[user.role] ?? ROLE_META.CUSTOM;
  const permSet = new Set(user.permissions);
  const can = (...perms: string[]) => perms.some((p) => permSet.has(p));

  const navGroups: NavGroupSpec[] = [
    {
      label: "Overview",
      items: [
        {
          label: "Dashboard",
          href: "/",
          icon: LayoutDashboard,
          visible: can(PERMISSIONS.DASHBOARD_VIEW),
        },
      ],
    },
    {
      label: "Sales & Portals",
      items: [
        {
          label: "POS Billing",
          href: "/pos",
          icon: CreditCard,
          visible: can(PERMISSIONS.POS_ACCESS, PERMISSIONS.POS_HISTORY_VIEW),
        },
        {
          label: "B2B Customer Portal",
          href: "/customer",
          icon: ShoppingBag,
          visible: can(PERMISSIONS.CUSTOMER_PORTAL_VIEW, PERMISSIONS.CUSTOMER_ORDER_MANAGE),
        },
        {
          label: "Supplier Portal",
          href: "/supplier",
          icon: Truck,
          visible: can(PERMISSIONS.SUPPLIER_PORTAL_VIEW),
        },
      ],
    },
    {
      label: "Inventory",
      items: [
        {
          label: "Products & Catalog",
          href: "/products",
          icon: Package,
          visible: can(PERMISSIONS.PRODUCT_VIEW),
        },
        {
          label: "Suppliers",
          href: "/suppliers",
          icon: Truck,
          visible: can(PERMISSIONS.SUPPLIER_VIEW),
        },
        {
          label: "Inventory Ops & Ledger",
          href: "/inventory",
          icon: ArrowLeftRight,
          visible: can(
            PERMISSIONS.INVENTORY_VIEW,
            PERMISSIONS.ISSUE_CREATE,
            PERMISSIONS.RETURN_CREATE,
            PERMISSIONS.ADJUSTMENT_REQUEST,
          ),
        },
        {
          label: "Warehouses & Transfers",
          href: "/warehouses",
          icon: Building2,
          visible: can(
            PERMISSIONS.INVENTORY_VIEW,
            PERMISSIONS.TRANSFER_REQUEST,
            PERMISSIONS.TRANSFER_APPROVE,
            PERMISSIONS.TRANSFER_DISPATCH_RECEIVE,
          ),
        },
      ],
    },
    {
      label: "Procurement",
      items: [
        {
          label: "Purchases (PR / PO)",
          href: "/purchases",
          icon: ShoppingCart,
          visible: can(
            PERMISSIONS.PURCHASING_VIEW,
            PERMISSIONS.PR_CREATE,
            PERMISSIONS.PR_APPROVE,
            PERMISSIONS.PO_CREATE,
            PERMISSIONS.PO_APPROVE,
          ),
        },
        {
          label: "Goods Receiving (GRN)",
          href: "/receiving",
          icon: PackageCheck,
          visible: can(
            PERMISSIONS.GRN_RECEIVE,
            PERMISSIONS.GRN_VERIFY_DISCREPANCY,
            PERMISSIONS.INVENTORY_VIEW,
          ),
        },
        {
          label: "Vendor Dispatches",
          href: "/supplier",
          icon: Truck,
          visible: can(PERMISSIONS.PURCHASING_VIEW) && !can(PERMISSIONS.SUPPLIER_PORTAL_VIEW),
        },
      ],
    },
    {
      label: "Analytics & Quality",
      items: [
        {
          label: "Q13 Benchmarks",
          href: "/benchmarks",
          icon: Gauge,
          visible: can(PERMISSIONS.SEARCH_AND_BENCHMARK),
        },
        {
          label: "Reports & Exports",
          href: "/reports",
          icon: FileBarChart2,
          visible: can(PERMISSIONS.REPORTS_VIEW),
        },
        {
          label: "TQM Quality Hub",
          href: "/tqm",
          icon: Sparkles,
          visible: user.role === "SUPER_ADMIN" && can(PERMISSIONS.TQM_VIEW),
        },
        {
          label: "Complaints & Escalations",
          href: "/complaints",
          icon: MessageSquareWarning,
          visible: !user.mustChangePassword,
        },
      ],
    },
    {
      label: "Administration",
      items: [
        {
          label: "Platform Governance",
          href: "/platform",
          icon: ShieldCheck,
          visible: can(PERMISSIONS.PLATFORM_STORES_MANAGE, PERMISSIONS.PLATFORM_STATS_VIEW),
        },
        {
          label: can(PERMISSIONS.ADMIN_USERS_MANAGE, PERMISSIONS.ADMIN_ROLES_MANAGE)
            ? "Users, Roles & RBAC"
            : "Audit Logs & Compliance",
          href: "/admin",
          icon: ShieldCheck,
          visible: can(
            PERMISSIONS.ADMIN_USERS_MANAGE,
            PERMISSIONS.ADMIN_ROLES_MANAGE,
            PERMISSIONS.ADMIN_SETTINGS_MANAGE,
            PERMISSIONS.ADMIN_AUDIT_VIEW,
          ),
        },
      ],
    },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.visible),
    }))
    .filter((group) => group.items.length > 0);

  const initials =
    user.name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "SF";

  const homeHref = can(PERMISSIONS.DASHBOARD_VIEW) ? "/" : user.defaultRoute || "/";
  const router = useRouter();

  // Warm the Next.js App Router client cache for permitted routes during browser idle time
  useEffect(() => {
    const hrefs = Array.from(
      new Set(navGroups.flatMap((g) => g.items.map((item) => item.href))),
    ).filter((href) => href !== pathname);
    if (hrefs.length === 0) return;

    const prefetchAll = () => {
      for (const href of hrefs) {
        router.prefetch(href);
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(prefetchAll, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = globalThis.setTimeout(prefetchAll, 900);
    return () => globalThis.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className={isCollapsed ? "justify-center px-2" : "justify-between"}>
        <Link
          href={homeHref}
          aria-label={isCollapsed ? "StockFlow Home" : undefined}
          onClick={() => setOpenMobile(false)}
          className="flex items-center gap-2.5 overflow-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-ring)]"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-cyan-500/35 bg-[#090909]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/stockflow-mark.png"
              alt="StockFlow"
              width={32}
              height={32}
              className="h-8 w-8 object-cover"
            />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-[var(--foreground)]">
                StockFlow
              </p>
              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                TQM Q13 Inventory
              </p>
            </div>
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent>
        {navGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.href === "/"
                      ? pathname === "/" || pathname === "/dashboard"
                      : pathname.startsWith(item.href);
                  return (
                    <SidebarMenuItem key={`${group.label}-${item.href}`}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.label}
                      >
                        <Link
                          href={item.href}
                          onClick={() => setOpenMobile(false)}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className={isCollapsed ? "sr-only" : "truncate"}>
                            {item.label}
                          </span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  tabIndex={0}
                  aria-label={`${user.name} (${user.roleLabel})`}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--secondary)] text-[11px] font-semibold text-[var(--foreground)]"
                >
                  {initials}
                </div>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p className="font-semibold">{user.name}</p>
                <p className="text-[11px] text-[var(--muted-foreground)]">
                  {user.roleLabel} · {user.username ?? user.email}
                </p>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <LoadingButton
                  type="button"
                  allowOffline
                  loading={signingOut}
                  aria-label="Sign Out"
                  onClick={onSignOut}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-transparent text-[var(--muted-foreground)] hover:bg-[var(--sidebar-accent)] hover:text-[var(--foreground)]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                </LoadingButton>
              </TooltipTrigger>
              <TooltipContent side="right">Sign Out</TooltipContent>
            </Tooltip>
            <InstallPwaButton variant="sidebar-icon" />
          </div>
        ) : (
          <div className="space-y-2.5">
            <InstallPwaButton variant="sidebar" />
            <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
              <p className="truncate text-xs font-semibold text-[var(--foreground)]">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                {user.username ? `@${user.username}` : user.email}
              </p>
              <span
                className={`mt-1.5 inline-block rounded px-2 py-0.5 text-[11px] font-medium ${roleMeta.badgeClass}`}
              >
                {user.roleLabel}
              </span>
            </div>
            <LoadingButton
              type="button"
              allowOffline
              loading={signingOut}
              loadingText="Signing out..."
              onClick={onSignOut}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-[var(--border)] bg-transparent px-2.5 py-1.5 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--sidebar-accent)]"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Sign Out</span>
            </LoadingButton>
          </div>
        )}
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, pushToast } = useAppUi();
  const [signingOut, setSigningOut] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const canQuickSearch =
    !user.mustChangePassword && user.permissions.includes(PERMISSIONS.SEARCH_AND_BENCHMARK);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      clearAllDeviceCache();
      await signOut({ redirect: false }).catch(() => undefined);
      // Clear Auth.js/NextAuth cookies directly on the active origin so custom domains
      // (e.g. ihgst-portal.quest) never get stuck when AUTH_URL points to vercel.app.
      window.location.assign("/api/auth/session-reset?reason=signed_out");
    } catch {
      setSigningOut(false);
    }
  }

  async function handlePasswordReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      pushToast({
        type: "error",
        title: "Passwords do not match",
        message: "New password and confirmation must match.",
      });
      return;
    }
    setSavingPw(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Could not change password", message: data.error });
        return;
      }
      pushToast({
        type: "success",
        title: "Password updated",
        message: "Please sign in with your new password.",
      });
      clearAllDeviceCache();
      await signOut({ redirect: false });
      router.push("/login?reason=session_updated");
      router.refresh();
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Password change failed." });
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <SidebarProvider defaultOpen={true}>
      <AppSidebarInner
        user={user}
        pathname={pathname}
        signingOut={signingOut}
        onSignOut={() => void handleSignOut()}
      />

      <SidebarInset>
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)]/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 text-xs text-[var(--muted-foreground)]">
            <SidebarTrigger />
            <span className="hidden h-4 w-px bg-[var(--border)] sm:inline-block" />
            <span className="font-semibold text-[var(--foreground)]">StockFlow</span>
            <span>/</span>
            <span className="truncate font-mono text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
              {pathname === "/" || pathname === "/dashboard"
                ? "Workspace Overview"
                : pathname.slice(1)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canQuickSearch && <QuickSearch />}
            <NotificationBell />
            <InstallPwaButton variant="header" />
            <ConnectivityBadge />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-transparent text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <PwaWorkspaceBanners />

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {user.mustChangePassword ? (
            <div className="mx-auto mt-8 max-w-md rounded-xl border border-amber-300 bg-[var(--card)] p-6 shadow-sm dark:border-amber-800">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <KeyRound className="h-5 w-5" />
                <h1 className="text-base font-semibold text-[var(--foreground)]">
                  Mandatory Password Change Required
                </h1>
              </div>
              <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                Your administrator required a password update on first login. Set a new personal
                password before accessing StockFlow workflows.
              </p>

              <form onSubmit={handlePasswordReset} className="mt-5 space-y-3 text-xs">
                <div>
                  <label className="block font-medium">Current / Temporary Password</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--input)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium">New Password (minimum 8 characters)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--input)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--input)] px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-medium hover:bg-[var(--accent)]"
                  >
                    Sign Out
                  </button>
                  <LoadingButton
                    type="submit"
                    loading={savingPw}
                    loadingText="Updating Password..."
                    className="rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90"
                  >
                    Save Password &amp; Re-Authenticate
                  </LoadingButton>
                </div>
              </form>
            </div>
          ) : (
            children
          )}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
