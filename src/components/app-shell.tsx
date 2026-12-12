"use client";

import type { Role } from "@prisma/client";
import {
  ArrowLeftRight,
  Building2,
  FileBarChart2,
  Gauge,
  LayoutDashboard,
  LogOut,
  Moon,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";
import {
  ConnectivityBadge,
  InstallPwaButton,
  PwaWorkspaceBanners,
} from "@/components/pwa-controls";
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
import { ROLE_META } from "@/lib/rbac";

interface AppShellProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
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
  const roleMeta = ROLE_META[user.role];

  const navGroups: NavGroupSpec[] = [
    {
      label: "Overview",
      items: [
        {
          label: "Dashboard",
          href: "/",
          icon: LayoutDashboard,
          visible: true,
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
          visible: true,
        },
        {
          label: "Suppliers",
          href: "/suppliers",
          icon: Truck,
          visible: true,
        },
        {
          label: "Inventory Ops & Ledger",
          href: "/inventory",
          icon: ArrowLeftRight,
          visible: true,
        },
        {
          label: "Warehouses & Transfers",
          href: "/warehouses",
          icon: Building2,
          visible: true,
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
          visible: true,
        },
        {
          label: "Goods Receiving (GRN)",
          href: "/receiving",
          icon: PackageCheck,
          visible: true,
        },
      ],
    },
    {
      label: "Analytics",
      items: [
        {
          label: "Q13 Benchmarks",
          href: "/benchmarks",
          icon: Gauge,
          visible: true,
        },
        {
          label: "Reports & Exports",
          href: "/reports",
          icon: FileBarChart2,
          visible: true,
        },
      ],
    },
    {
      label: "Quality Management",
      items: [
        {
          label: "TQM Quality Hub",
          href: "/tqm",
          icon: Sparkles,
          visible: true,
        },
      ],
    },
    {
      label: "Administration",
      items: [
        {
          label: "Admin & RBAC",
          href: "/admin",
          icon: ShieldCheck,
          visible: user.role === "ADMIN",
        },
      ],
    },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.visible),
    }))
    .filter((group) => group.items.length > 0);

  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "SF";

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className={isCollapsed ? "justify-center px-2" : "justify-between"}>
        <Link
          href="/"
          aria-label={isCollapsed ? "StockFlow Home" : undefined}
          onClick={() => setOpenMobile(false)}
          className="flex items-center gap-2.5 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-ring)] rounded-md"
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
                    <SidebarMenuItem key={item.href}>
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
                  aria-label={`${user.name} (${roleMeta.label})`}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--secondary)] text-[11px] font-semibold text-[var(--foreground)]"
                >
                  {initials}
                </div>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p className="font-semibold">{user.name}</p>
                <p className="text-[11px] text-[var(--muted-foreground)]">
                  {roleMeta.label} • {user.email}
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
                {user.email}
              </p>
              <span
                className={`mt-1.5 inline-block rounded px-2 py-0.5 text-[11px] font-medium ${roleMeta.badgeClass}`}
              >
                {roleMeta.label}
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
  const { theme, toggleTheme } = useAppUi();
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    // Sync theme on mount if already persisted
    const saved = window.localStorage.getItem("stockflow-theme");
    if (saved === "dark") {
      document.documentElement.classList.add("dark");
    }
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut({ redirect: false });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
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
            <QuickSearch />
            <InstallPwaButton variant="header" />
            <ConnectivityBadge />
            <span className="hidden rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)] lg:inline-flex">
              Q13 Search &amp; Benchmark Ready
            </span>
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

        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
