"use client";

import {
  ArrowRight,
  ArrowUp,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  FileSpreadsheet,
  Gauge,
  Keyboard,
  Layers,
  Lock,
  PackageCheck,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Zap,
} from "lucide-react";
import { useState } from "react";

type ShowcaseTabKey = "q13" | "ledger" | "multistore" | "tqm";

interface TabSpec {
  key: ShowcaseTabKey;
  label: string;
  badge: string;
  headline: string;
  problemSolved: string;
  bullets: string[];
  accentClass: string;
  pillBgClass: string;
}

const SHOWCASE_TABS: TabSpec[] = [
  {
    key: "q13",
    label: "Q13 Instant Search",
    badge: "Quality Goal Q13",
    headline: "Find Any SKU, Supplier, or PO in Milliseconds — Even at 25,000+ Items",
    problemSolved:
      "Slow catalog lookups stall warehouse receiving, purchasing, and checkout counters as inventory grows.",
    bullets: [
      "Press Ctrl+K (or Cmd+K) anywhere for instant multi-entity Global Quick Search.",
      "Combine keyword, SKU, barcode, category, warehouse, stock status, and date filters.",
      "Bi-directional server sorting + B-tree & pg_trgm trigram indexes keep speed flat up to 25K rows.",
      "Live Benchmark Lab (/benchmarks) proves 41.8× faster SKU lookup & 7.9×–14.4× faster filters.",
    ],
    accentClass: "text-cyan-600 dark:text-cyan-400",
    pillBgClass: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  },
  {
    key: "ledger",
    label: "3-Way AP & Zero Oversell",
    badge: "Poka-Yoke Controls",
    headline: "Stop Negative Stock, Duplicate Receipts, and Vendor Overbilling Automatically",
    problemSolved:
      "Manual spreadsheets allow concurrent overselling, duplicate GRNs, self-approvals, and unchecked supplier bills.",
    bullets: [
      "Atomic row-locked Stock Ledger guarantees zero negative balances under simultaneous requests.",
      "Universal no-self-approval across PR, PO, GRN verification, Issues, Adjustments, Transfers & AP.",
      "Automated 3-Way AP Matching compares PO + cumulative GRN accepted qty + Vendor Invoice.",
      "One-click Ledger Reconciliation verifies 100% balance accuracy across all warehouses.",
    ],
    accentClass: "text-emerald-600 dark:text-emerald-400",
    pillBgClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  {
    key: "multistore",
    label: "Multi-Store & Portals",
    badge: "Commercial Scale",
    headline: "Run Multiple Isolated Stores, POS Checkout, B2B Buyers & Suppliers in One App",
    problemSolved:
      "Growing businesses outgrow single-store tools and waste hours coordinating buyers and suppliers over phone/email.",
    bullets: [
      "Platform Super Admin governs stores cleanly while Store Admins manage isolated store operations.",
      "Dynamic Custom Role Builder lets Admins tailor permissions with instant server enforcement.",
      "Keyboard-first POS Billing (Ctrl+I product search, 0-stock block, GST & PDF receipts).",
      "Dedicated B2B Customer Portal (multi-store ordering) & Supplier Portal (shipment dispatches).",
    ],
    accentClass: "text-sky-600 dark:text-sky-400",
    pillBgClass: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  {
    key: "tqm",
    label: "Embedded TQM Hub",
    badge: "Continuous Quality",
    headline: "House of Quality, FMEA, Pareto, Fishbone & PDCA Driven by Real Operations",
    problemSolved:
      "Quality spreadsheets go stale fast and disconnect risk tracking from actual receiving and transfer defects.",
    bullets: [
      "Live FMEA & RPN Calculator (Severity × Occurrence × Detection) with audit trail history.",
      "GRN damaged/rejected items and transfer transit losses auto-feed Defect Checksheets.",
      "Real-time Pareto (80/20) & 4M Ishikawa Fishbone diagrams — zero fabricated dummy defects.",
      "Track Plan-Do-Check-Act (PDCA) improvement cycles alongside 6 exportable CSV/XLSX/PDF reports.",
    ],
    accentClass: "text-amber-600 dark:text-amber-400",
    pillBgClass: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
];

const EASINESS_CARDS = [
  {
    icon: Keyboard,
    title: "Keyboard-First Speed",
    desc: "Press Ctrl+K anywhere to jump across products, suppliers, and POs, or Ctrl+I in POS to add items in one keystroke.",
  },
  {
    icon: Bell,
    title: "Smart Role Notifications",
    desc: "Header Notification Bell and /notifications Centre alert the exact next role on approvals, low stock, and dispatches.",
  },
  {
    icon: Smartphone,
    title: "Installable PWA App",
    desc: "Install StockFlow directly on desktop, tablet, or mobile with offline fallback and device-cached quick reads.",
  },
  {
    icon: ShieldCheck,
    title: "Zero-Friction Governance",
    desc: "Clean visual cues explain why self-approval or zero-stock actions are blocked before errors can happen.",
  },
  {
    icon: FileSpreadsheet,
    title: "1-Click Safe Exports",
    desc: "Download role-governed CSV, Excel (.xlsx), and PDF reports with automatic spreadsheet formula protection.",
  },
  {
    icon: Sparkles,
    title: "Adaptive Light & Dark UI",
    desc: "Matches your device theme automatically with resizable workspaces, loading skeletons, and crisp typography.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Request & Approve",
    desc: "Staff raise PRs; Purchase Manager prepares PO; Store Admin approves with zero self-approval.",
  },
  {
    step: "02",
    title: "Receive & Inspect",
    desc: "Storekeeper logs partial GRN; accepted stock updates Global WAC while defects hold for QC.",
  },
  {
    step: "03",
    title: "3-Way Match & Pay",
    desc: "Vendor invoice auto-matches PO + GRN; exact matches clear for AP settlement, variances hold.",
  },
  {
    step: "04",
    title: "Sell, Transfer & Improve",
    desc: "Execute POS/B2B sales, 4-stage warehouse transfers, live ledger search, and TQM PDCA cycles.",
  },
];

export function LoginLandingShowcase() {
  const [activeTab, setActiveTab] = useState<ShowcaseTabKey>("q13");
  const current = SHOWCASE_TABS.find((t) => t.key === activeTab) ?? SHOWCASE_TABS[0]!;

  function scrollToLogin() {
    document.getElementById("login-top")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <section
      aria-label="StockFlow Platform Overview and Capabilities"
      className="mx-auto mt-10 w-full max-w-5xl space-y-12 pb-12 pt-4"
    >
      {/* Scroll cue divider */}
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)] shadow-2xs">
          <ChevronDown className="h-3.5 w-3.5 text-cyan-500" />
          Explore Why Businesses Run on StockFlow
        </span>
      </div>

      {/* Hero Summary + Verified Metrics Strip */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xs sm:p-8">
        <div className="max-w-3xl space-y-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
            Built for Accuracy, Speed &amp; Total Quality Management
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[var(--foreground)] sm:text-3xl">
            Everything your inventory, purchasing, billing, and quality teams need — in one fast workspace.
          </h2>
          <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">
            StockFlow eliminates blind stock counts, slow catalog searches, duplicate deliveries, and
            unchecked vendor invoices by combining an atomic stock ledger with role-based workflows
            and Q13 indexed search.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 transition-colors hover:border-cyan-500/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Q13 Search Speed</span>
              <Zap className="h-4 w-4 text-cyan-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-[var(--foreground)]">41.8× Faster</p>
            <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
              Exact SKU lookup at 25,000 rows (0.045 ms engine)
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 transition-colors hover:border-emerald-500/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Ledger Integrity</span>
              <Lock className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-[var(--foreground)]">0 Discrepancies</p>
            <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
              Row-locked atomic stock &amp; 1-click reconciliation
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 transition-colors hover:border-sky-500/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">Multi-Store RBAC</span>
              <Store className="h-4 w-4 text-sky-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-[var(--foreground)]">10 Roles &amp; Portals</p>
            <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
              Super Admin, Stores, POS, B2B &amp; Supplier Portals
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 transition-colors hover:border-amber-500/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--muted-foreground)]">AP &amp; Quality Gate</span>
              <PackageCheck className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-[var(--foreground)]">3-Way Match</p>
            <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
              PO + GRN + Invoice verification &amp; live TQM Hub
            </p>
          </div>
        </div>
      </div>

      {/* Interactive Unique Feature Explorer */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              Interactive Feature Tour
            </p>
            <h3 className="mt-0.5 text-lg font-bold text-[var(--foreground)] sm:text-xl">
              Explore What Makes StockFlow Unique
            </h3>
          </div>

          {/* Dynamic Tab Switcher */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="StockFlow unique features">
            {SHOWCASE_TABS.map((t) => {
              const selected = t.key === activeTab;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(t.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                    selected
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-2xs"
                      : "border border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Tab Panel */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <span
              className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${current.pillBgClass}`}
            >
              {current.badge}
            </span>
            <h4 className="text-xl font-bold leading-snug text-[var(--foreground)]">
              {current.headline}
            </h4>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5 text-xs text-[var(--muted-foreground)]">
              <span className="font-semibold text-[var(--foreground)]">Problem Solved: </span>
              {current.problemSolved}
            </div>
            <ul className="space-y-2.5">
              {current.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--foreground)]">
                  <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${current.accentClass}`} />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Interactive Visual Preview Card matching selected tab */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--background)] p-5 lg:col-span-5">
            {activeTab === "q13" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
                    <Search className="h-3.5 w-3.5 text-cyan-500" />
                    25,000-Product Benchmark
                  </span>
                  <span className="rounded bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">
                    Neon PostgreSQL
                  </span>
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[var(--foreground)]">Exact SKU Lookup</span>
                      <span className="font-mono font-semibold text-cyan-600 dark:text-cyan-400">0.045 ms (41.8×)</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
                      <div className="h-full w-[6%] rounded-full bg-cyan-500" />
                    </div>
                    <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">vs. 1.881 ms unindexed (674 pages → 3 pages)</p>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[var(--foreground)]">Category + Price Filter</span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">0.298 ms (14.4×)</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
                      <div className="h-full w-[12%] rounded-full bg-emerald-500" />
                    </div>
                    <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">vs. 4.299 ms full sequential scan</p>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-[var(--foreground)]">Partial Name Search (Trigram)</span>
                      <span className="font-mono font-semibold text-sky-600 dark:text-sky-400">0.641 ms (7.9×)</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
                      <div className="h-full w-[18%] rounded-full bg-sky-500" />
                    </div>
                    <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">vs. 5.030 ms unindexed scan</p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "ledger" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
                    <Layers className="h-3.5 w-3.5 text-emerald-500" />
                    Automated 3-Way AP Gate
                  </span>
                  <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    MATCHED
                  </span>
                </div>
                <div className="space-y-2 text-[11px]">
                  <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2">
                    <span>1. Purchase Order (Approved)</span>
                    <span className="font-mono font-semibold">10 units · ₹245</span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2">
                    <span>2. Confirmed GRN Accepted</span>
                    <span className="font-mono font-semibold">10 units · WAC updated</span>
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2">
                    <span>3. Supplier Invoice</span>
                    <span className="font-mono font-semibold">10 units · ₹245</span>
                  </div>
                </div>
                <p className="rounded-md bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                  Any quantity or price mismatch triggers an automatic <strong>VARIANCE_HOLD</strong> requiring non-self Admin approval before payment.
                </p>
              </div>
            )}

            {activeTab === "multistore" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
                    <Building2 className="h-3.5 w-3.5 text-sky-500" />
                    Store-Isolated Architecture
                  </span>
                  <span className="rounded bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                    Tenant Safe
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold text-[var(--foreground)]">SF-MAIN Flagship</p>
                    <p className="mt-0.5 text-[var(--muted-foreground)]">Own SKUs, warehouses, AP &amp; roles</p>
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold text-[var(--foreground)]">TZ-001 TechZone</p>
                    <p className="mt-0.5 text-[var(--muted-foreground)]">Strictly isolated stock &amp; settings</p>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5 text-sky-500" />
                    POS (Ctrl+I) + B2B + Supplier Portals
                  </span>
                  <span className="font-mono text-sky-600 dark:text-sky-400">Live</span>
                </div>
              </div>
            )}

            {activeTab === "tqm" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
                    <Gauge className="h-3.5 w-3.5 text-amber-500" />
                    Live TQM Quality Hub
                  </span>
                  <span className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    Zero Fake Data
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold">FMEA &amp; RPN</p>
                    <p className="text-[var(--muted-foreground)]">Live S × O × D scoring (1–10)</p>
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold">Pareto (80/20)</p>
                    <p className="text-[var(--muted-foreground)]">Auto-fed from real defects</p>
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold">4M Fishbone</p>
                    <p className="text-[var(--muted-foreground)]">People · Process · Code · Infra</p>
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--card)] p-2.5">
                    <p className="font-semibold">PDCA Cycles</p>
                    <p className="text-[var(--muted-foreground)]">Plan → Do → Check → Act</p>
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={scrollToLogin}
              className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--accent)]"
            >
              <span>Try This Live With a Demo Role Above</span>
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Easiness & Ergonomics Grid */}
      <div className="space-y-4">
        <div className="text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
            Simple for Every Team Member
          </p>
          <h3 className="mt-1 text-xl font-bold text-[var(--foreground)]">
            Powerful Controls Without the Learning Curve
          </h3>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {EASINESS_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="group rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 transition-all hover:-translate-y-0.5 hover:border-cyan-500/40 hover:shadow-sm"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] text-cyan-600 transition-colors group-hover:border-cyan-500/40 dark:text-cyan-400">
                  <Icon className="h-4 w-4" />
                </div>
                <h4 className="mt-3 text-sm font-semibold text-[var(--foreground)]">{card.title}</h4>
                <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">{card.desc}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* End-to-End Business Flow + Bottom CTA */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              Connected Operations
            </p>
            <h3 className="mt-0.5 text-lg font-bold text-[var(--foreground)]">
              One Seamless Flow From Purchase Request to Balance Sheet
            </h3>
          </div>
          <button
            type="button"
            onClick={scrollToLogin}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
          >
            <span>Sign In or Pick a Demo Role</span>
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((ws, idx) => (
            <div
              key={ws.step}
              className="relative rounded-xl border border-[var(--border)] bg-[var(--background)] p-4"
            >
              <div className="flex items-center justify-between">
                <span className="rounded bg-[var(--secondary)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--foreground)]">
                  STEP {ws.step}
                </span>
                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ArrowRight className="hidden h-3.5 w-3.5 text-[var(--muted-foreground)] lg:block" />
                )}
              </div>
              <h4 className="mt-2.5 text-sm font-semibold text-[var(--foreground)]">{ws.title}</h4>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted-foreground)]">{ws.desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4 text-[11px] text-[var(--muted-foreground)]">
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-cyan-500" />
            StockFlow — BBAT104 Total Quality Management (Q13 Faster Search &amp; Retrieval)
          </span>
          <span>Signing in opens your role-tailored operational dashboard unchanged.</span>
        </div>
      </div>
    </section>
  );
}
