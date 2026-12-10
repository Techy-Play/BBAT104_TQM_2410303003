"use client";

import { Loader2 } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

const NAV_START_EVENT = "stockflow:nav-start";
const NAV_FINISH_EVENT = "stockflow:nav-finish";
const ROUTE_SKELETON_UNMOUNT_EVENT = "stockflow:route-skeleton-unmount";
export const NAV_SHOW_DELAY_MS = 80;
export const NAV_SAFETY_TIMEOUT_MS = 8000;
const SHOW_DELAY_MS = NAV_SHOW_DELAY_MS;
const SAFETY_TIMEOUT_MS = NAV_SAFETY_TIMEOUT_MS;

export function normalizeRouteKey(pathname: string, search: string): string {
  if (!search || search === "?") return pathname;
  return search.startsWith("?") ? `${pathname}${search}` : `${pathname}?${search}`;
}

function getWindowRouteKey(): string {
  if (typeof window === "undefined") return "/";
  return normalizeRouteKey(window.location.pathname, window.location.search);
}

function hasActiveRouteSkeleton(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector('[data-route-skeleton="true"]') !== null;
}

/**
 * Triggers the global route-transition indicator for programmatic `router.push(...)` calls
 * (e.g. Global Quick Search navigation) when navigating to a distinct URL.
 */
export function notifyNavigationStart(targetHref?: string) {
  if (typeof window === "undefined") return;
  if (targetHref) {
    try {
      const target = new URL(targetHref, window.location.origin);
      const current = getWindowRouteKey();
      const next = normalizeRouteKey(target.pathname, target.search);
      if (current === next) return;
    } catch {
      // Ignore malformed URLs and still dispatch
    }
  }
  window.dispatchEvent(new CustomEvent(NAV_START_EVENT));
}

/** Clears active navigation progress immediately (e.g. when a route error boundary mounts). */
export function notifyNavigationFinish() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NAV_FINISH_EVENT));
}

/** Notifies NavigationProgress when a route-level Suspense `loading.tsx` skeleton unmounts. */
export function notifyRouteSkeletonUnmount() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ROUTE_SKELETON_UNMOUNT_EVENT));
}

function RouteCompletionObserver({
  onCommit,
}: {
  onCommit: (committedKey: string) => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const key = normalizeRouteKey(pathname, searchParams.toString());

  useEffect(() => {
    onCommit(key);
  }, [key, onCommit]);

  return null;
}

export function NavigationProgress() {
  const [visible, setVisible] = useState(false);
  const committedKeyRef = useRef<string | null>(null);
  const activeNavRef = useRef(false);
  const pathnameCommittedRef = useRef(true);
  const delayTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const finishNavigation = useCallback(
    (committedKey?: string) => {
      if (committedKey !== undefined) {
        committedKeyRef.current = committedKey;
      }
      activeNavRef.current = false;
      pathnameCommittedRef.current = true;
      clearTimers();
      setVisible(false);
    },
    [clearTimers],
  );

  const handleRouteCommit = useCallback(
    (committedKey: string) => {
      const isInitialMount = committedKeyRef.current === null;
      committedKeyRef.current = committedKey;
      pathnameCommittedRef.current = true;

      if (isInitialMount) {
        return;
      }

      // If loading.tsx Suspense fallback is currently in the DOM, keep progress active
      // until the real page streams in and unmounts DashboardPageSkeleton.
      if (hasActiveRouteSkeleton()) {
        return;
      }

      finishNavigation(committedKey);
    },
    [finishNavigation],
  );

  const beginNavigation = useCallback(
    (fromPopState = false) => {
      if (
        fromPopState &&
        committedKeyRef.current === getWindowRouteKey() &&
        !hasActiveRouteSkeleton()
      ) {
        finishNavigation();
        return;
      }

      clearTimers();
      activeNavRef.current = true;
      pathnameCommittedRef.current = false;

      delayTimerRef.current = window.setTimeout(() => {
        if (!activeNavRef.current) return;
        if (
          fromPopState &&
          committedKeyRef.current === getWindowRouteKey() &&
          !hasActiveRouteSkeleton()
        ) {
          finishNavigation();
          return;
        }
        setVisible(true);
      }, SHOW_DELAY_MS);

      safetyTimerRef.current = window.setTimeout(() => {
        finishNavigation();
      }, SAFETY_TIMEOUT_MS);
    },
    [clearTimers, finishNavigation],
  );

  useEffect(() => {
    function handleDocumentClick(e: MouseEvent) {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const target = e.target as Element | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:")
      ) {
        return;
      }

      try {
        const dest = new URL(anchor.href, window.location.origin);
        if (dest.origin !== window.location.origin) return;
        const currentUrl = getWindowRouteKey();
        const nextUrl = normalizeRouteKey(dest.pathname, dest.search);
        if (currentUrl === nextUrl) return;
        beginNavigation(false);
      } catch {
        // Ignore invalid href
      }
    }

    function handleCustomStart() {
      beginNavigation(false);
    }

    function handleCustomFinish() {
      finishNavigation();
    }

    function handleSkeletonUnmount() {
      if (activeNavRef.current && pathnameCommittedRef.current && !hasActiveRouteSkeleton()) {
        finishNavigation();
      }
    }

    function handlePopState() {
      beginNavigation(true);
    }

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener(NAV_START_EVENT, handleCustomStart);
    window.addEventListener(NAV_FINISH_EVENT, handleCustomFinish);
    window.addEventListener(ROUTE_SKELETON_UNMOUNT_EVENT, handleSkeletonUnmount);
    window.addEventListener("popstate", handlePopState);
    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener(NAV_START_EVENT, handleCustomStart);
      window.removeEventListener(NAV_FINISH_EVENT, handleCustomFinish);
      window.removeEventListener(ROUTE_SKELETON_UNMOUNT_EVENT, handleSkeletonUnmount);
      window.removeEventListener("popstate", handlePopState);
      clearTimers();
    };
  }, [beginNavigation, clearTimers, finishNavigation]);

  return (
    <>
      <Suspense fallback={null}>
        <RouteCompletionObserver onCommit={handleRouteCommit} />
      </Suspense>

      {visible && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Navigating to route"
          className="pointer-events-none fixed inset-x-0 top-0 z-50"
        >
          <div className="h-1 w-full bg-blue-600 motion-safe:animate-pulse motion-reduce:animate-none" />
          <div className="mx-auto mt-2 flex w-fit items-center gap-1.5 rounded-full border border-blue-200 bg-white/95 px-3 py-1 text-[11px] font-medium text-blue-700 shadow-sm dark:border-blue-800 dark:bg-slate-900/95 dark:text-blue-300">
            <Loader2
              aria-hidden="true"
              className="h-3.5 w-3.5 motion-safe:animate-spin motion-reduce:animate-none"
            />
            <span>Loading page...</span>
          </div>
        </div>
      )}
    </>
  );
}
