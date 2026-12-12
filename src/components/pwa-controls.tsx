"use client";

import { CheckCircle2, Download, HelpCircle, RefreshCw, Smartphone, WifiOff, X } from "lucide-react";
import { usePwaOptional } from "@/components/pwa-provider";
import { Button } from "@/components/ui/button";

interface InstallPwaButtonProps {
  variant?: "sidebar" | "sidebar-icon" | "login";
}

export function InstallPwaButton({ variant = "sidebar" }: InstallPwaButtonProps) {
  const {
    canInstall,
    isInstalled,
    platformInfo,
    promptInstall,
    setShowInstallHelp,
  } = usePwaOptional();

  if (isInstalled) {
    if (variant === "sidebar") {
      return (
        <div
          aria-label="StockFlow installed in standalone mode"
          className="flex items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--muted-foreground)]"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          <span>Installed App</span>
        </div>
      );
    }
    return null;
  }

  if (canInstall) {
    if (variant === "sidebar-icon") {
      return (
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Install StockFlow"
          title="Install StockFlow"
          onClick={() => void promptInstall()}
          className="h-8 w-8 border-cyan-500/40 bg-[#0D0D0D] text-cyan-400 hover:bg-[#1B1B1B] hover:text-cyan-300"
        >
          <Download className="h-3.5 w-3.5" />
        </Button>
      );
    }

    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Install StockFlow"
        onClick={() => void promptInstall()}
        className="w-full border-cyan-500/40 bg-cyan-500/10 text-xs font-medium text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Install StockFlow</span>
      </Button>
    );
  }

  if (platformInfo.showIosGuide) {
    if (variant === "sidebar-icon") {
      return (
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Install StockFlow on iOS"
          title="Install on iPhone / iPad"
          onClick={() => setShowInstallHelp(true)}
          className="h-8 w-8 border-[var(--border)] bg-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <Smartphone className="h-3.5 w-3.5" />
        </Button>
      );
    }

    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="How to install StockFlow on iOS"
        onClick={() => setShowInstallHelp(true)}
        className="w-full border-[var(--border)] bg-[var(--secondary)] text-xs font-medium text-[var(--foreground)] hover:bg-[var(--accent)]"
      >
        <Smartphone className="h-3.5 w-3.5 text-cyan-500" />
        <span>Install on iPhone / iPad</span>
      </Button>
    );
  }

  if (variant === "login") {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label="View browser installation guide"
        onClick={() => setShowInstallHelp(true)}
        className="w-full text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        <span>App Install Instructions</span>
      </Button>
    );
  }

  return null;
}

export function ConnectivityBadge() {
  const { connectivity } = usePwaOptional();

  if (connectivity === "offline") {
    return (
      <span
        role="status"
        aria-label="Offline mode active"
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">Offline</span>
      </span>
    );
  }

  if (connectivity === "reconnecting") {
    return (
      <span
        role="status"
        aria-label="Reconnecting to StockFlow server"
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span className="hidden sm:inline">Reconnecting</span>
      </span>
    );
  }

  return (
    <span
      title="Connected to StockFlow server"
      aria-label="Online"
      className="hidden items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)] md:inline-flex"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      <span>Online</span>
    </span>
  );
}

export function PwaWorkspaceBanners() {
  const {
    canInstall,
    isInstalled,
    bannerDismissed,
    connectivity,
    platformInfo,
    updateAvailable,
    dismissBanner,
    promptInstall,
    setShowInstallHelp,
    applyUpdate,
  } = usePwaOptional();

  const showInstallBanner =
    !isInstalled && !bannerDismissed && (canInstall || platformInfo.showIosGuide);

  if (connectivity === "online" && !updateAvailable && !showInstallBanner) {
    return null;
  }

  return (
    <div className="space-y-2 border-b border-[var(--border)] bg-[var(--background)] px-4 py-2.5 sm:px-6">
      {connectivity === "offline" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              <strong>Offline Mode:</strong> Cached UI assets remain loaded, while live inventory
              movements, receipts, approvals, and reports are disabled until server connectivity
              returns.
            </span>
          </span>
        </div>
      )}

      {connectivity === "reconnecting" && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          <span>Restoring connection to StockFlow server...</span>
        </div>
      )}

      {updateAvailable && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs text-[var(--foreground)]"
        >
          <span>A new version of StockFlow is ready with updated static assets.</span>
          <Button type="button" size="sm" onClick={applyUpdate} className="h-7 px-3 text-xs">
            <RefreshCw className="h-3 w-3" />
            Reload Update
          </Button>
        </div>
      )}

      {showInstallBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/stockflow-mark.png"
              alt=""
              width={20}
              height={20}
              className="h-5 w-5 rounded border border-cyan-500/35 object-cover"
            />
            <span className="text-[var(--foreground)]">
              Install <strong>StockFlow</strong> for standalone desktop &amp; mobile app launch.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                canInstall ? void promptInstall() : setShowInstallHelp(true)
              }
              className="h-7 px-3 text-xs"
            >
              <Download className="h-3 w-3" />
              {canInstall ? "Install StockFlow" : "How to Install"}
            </Button>
            <button
              type="button"
              aria-label="Dismiss install banner"
              onClick={dismissBanner}
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
