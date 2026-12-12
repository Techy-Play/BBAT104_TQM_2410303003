"use client";

import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode, useEffect } from "react";
import { notifyRouteSkeletonUnmount } from "@/components/navigation-progress";
import { usePwaOptional } from "@/components/pwa-provider";

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-md bg-zinc-200/80 motion-safe:animate-pulse motion-reduce:animate-none dark:bg-[#242424] ${className}`}
    />
  );
}

export function TableSkeleton({
  rows = 6,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div
      role="status"
      aria-label="Loading table data"
      className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
    >
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="grid gap-3"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <Skeleton key={cIdx} className="h-6 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardPageSkeleton({
  variant = "table",
}: {
  variant?: "cards" | "table" | "split";
}) {
  useEffect(() => {
    return () => {
      queueMicrotask(() => notifyRouteSkeletonUnmount());
    };
  }, []);

  return (
    <div
      role="status"
      aria-label="Loading workspace page"
      data-route-skeleton="true"
      className="mx-auto max-w-7xl space-y-5"
    >
      <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-cyan-500/30 bg-[#090909]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/stockflow-mark.png"
            alt=""
            width={36}
            height={36}
            className="h-9 w-9 object-cover motion-safe:animate-pulse motion-reduce:animate-none"
          />
        </div>
        <div className="min-w-0 flex-1">
          <Skeleton className="h-5 w-64 max-w-full" />
          <Skeleton className="mt-2 h-3.5 w-96 max-w-full" />
        </div>
      </div>

      {variant === "cards" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5"
            >
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="mt-3 h-7 w-20" />
            </div>
          ))}
        </div>
      )}

      {variant === "split" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5 lg:col-span-4">
            <Skeleton className="h-4 w-40" />
            <div className="mt-4 space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          </div>
          <div className="lg:col-span-8">
            <TableSkeleton rows={6} cols={4} />
          </div>
        </div>
      ) : (
        <TableSkeleton rows={6} cols={5} />
      )}
    </div>
  );
}

interface LoadingButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  loadingText?: string;
  allowOffline?: boolean;
  children: ReactNode;
}

export function LoadingButton({
  loading = false,
  loadingText,
  allowOffline = false,
  disabled,
  title,
  className = "",
  children,
  ...rest
}: LoadingButtonProps) {
  const { connectivity } = usePwaOptional();
  const offlineBlocked = !allowOffline && connectivity === "offline";
  const effectiveDisabled = Boolean(loading || disabled || offlineBlocked);

  return (
    <button
      {...rest}
      disabled={effectiveDisabled}
      aria-busy={loading}
      title={
        offlineBlocked
          ? "Server connectivity required — unavailable while offline."
          : title
      }
      className={`inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {loading && (
        <Loader2
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin motion-reduce:animate-none"
        />
      )}
      <span className="inline-flex items-center justify-center gap-2">
        {loading && loadingText ? loadingText : children}
      </span>
    </button>
  );
}

export function InlineErrorState({
  title = "Unable to load data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-[#1B1B1B] dark:text-rose-200 dark:hover:bg-[#242424]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--secondary)]/60 px-6 py-10 text-center">
      <Inbox className="h-8 w-8 text-[var(--muted-foreground)]" />
      <p className="mt-2.5 text-sm font-medium text-[var(--foreground)]">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-xs text-[var(--muted-foreground)]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
