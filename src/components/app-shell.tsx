"use client";

import type { Role } from "@prisma/client";
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Truck,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { useAppUi } from "@/components/providers";
import { QuickSearch } from "@/components/quick-search";
import { LoadingButton } from "@/components/ui/loading";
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

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useAppUi();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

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

  const roleMeta = ROLE_META[user.role];

  const navItems = [
    {
      label: "Workspace Overview",
      href: "/",
      icon: LayoutDashboard,
      visible: true,
    },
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
    {
      label: "TQM & Quality Hub",
      href: "/tqm",
      icon: Sparkles,
      visible: true,
    },
    {
      label: "Admin & RBAC",
      href: "/admin",
      icon: ShieldCheck,
      visible: user.role === "ADMIN",
    },
  ].filter((item) => item.visible);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 md:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-150 md:static dark:border-slate-800 dark:bg-slate-900 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        } ${collapsed ? "md:w-16 w-64" : "w-64"}`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3 dark:border-slate-800">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-blue-600 text-white">
              <Boxes className="h-4 w-4" />
            </div>
            {(!collapsed || mobileMenuOpen) && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight">StockFlow</p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  TQM Q13 Inventory
                </p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 md:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5" aria-label="Primary Navigation">
          {(!collapsed || mobileMenuOpen) && (
            <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Active Modules
            </p>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {(!collapsed || mobileMenuOpen) && (
                  <span className="truncate">{item.label}</span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          {(!collapsed || mobileMenuOpen) && (
            <div className="mb-2.5">
              <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {user.email}
              </p>
              <span
                className={`mt-1.5 inline-block rounded px-2 py-0.5 text-[11px] font-medium ${roleMeta.badgeClass}`}
              >
                {roleMeta.label}
              </span>
            </div>
          )}
          <LoadingButton
            type="button"
            loading={signingOut}
            loadingText="Signing out..."
            onClick={() => void handleSignOut()}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {(!collapsed || mobileMenuOpen) && <span>Sign Out</span>}
          </LoadingButton>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 md:hidden dark:border-slate-700 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="font-medium text-slate-800 dark:text-slate-200">StockFlow</span>
            <span>/</span>
            <span className="truncate">
              {pathname === "/" ? "Workspace Overview" : pathname.slice(1).toUpperCase()}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <QuickSearch />
            <span className="hidden rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 lg:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Q13 Search &amp; Benchmark Ready
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
