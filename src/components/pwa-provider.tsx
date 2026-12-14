"use client";

import {
  CheckCircle2,
  Download,
  Monitor,
  RefreshCw,
  Share,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useAppUi } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { detectPwaPlatform, isStandaloneDisplayMode, type PwaPlatformInfo } from "@/lib/pwa";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface Window {
    __stockflowDeferredPrompt?: BeforeInstallPromptEvent | null;
    __stockflowAppInstalled?: boolean;
  }
}

export type ConnectivityState = "online" | "offline" | "reconnecting";
export type ServiceWorkerStatus = "registering" | "active" | "unsupported" | "error";

export interface PwaContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  connectivity: ConnectivityState;
  swStatus: ServiceWorkerStatus;
  platformInfo: PwaPlatformInfo;
  updateAvailable: boolean;
  bannerDismissed: boolean;
  showInstallHelp: boolean;
  setShowInstallHelp: (open: boolean) => void;
  dismissBanner: () => void;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  applyUpdate: () => void;
}

const DEFAULT_PLATFORM_INFO: PwaPlatformInfo = {
  platform: "unknown",
  isIosSafari: false,
  isStandalone: false,
  showIosGuide: false,
};

const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwaOptional(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (ctx) {
    return ctx;
  }
  return {
    canInstall: false,
    isInstalled: false,
    connectivity: "online",
    swStatus: "registering",
    platformInfo: DEFAULT_PLATFORM_INFO,
    updateAvailable: false,
    bannerDismissed: false,
    showInstallHelp: false,
    setShowInstallHelp: () => undefined,
    dismissBanner: () => undefined,
    promptInstall: async () => "unavailable",
    applyUpdate: () => undefined,
  };
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error("usePwa must be used inside PwaProvider.");
  }
  return ctx;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useAppUi();
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);

  const [canInstall, setCanInstall] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [connectivity, setConnectivity] = useState<ConnectivityState>("online");
  const [swStatus, setSwStatus] = useState<ServiceWorkerStatus>("registering");
  const [platformInfo, setPlatformInfo] = useState<PwaPlatformInfo>(DEFAULT_PLATFORM_INFO);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  useEffect(() => {
    const standalone =
      isStandaloneDisplayMode() || Boolean(window.__stockflowAppInstalled);
    setIsInstalled(standalone);
    setPlatformInfo(detectPwaPlatform(window.navigator.userAgent, standalone));
    setConnectivity(window.navigator.onLine ? "online" : "offline");

    // Pick up any beforeinstallprompt captured by the root <head> script before hydration.
    if (!standalone && window.__stockflowDeferredPrompt) {
      deferredPromptRef.current = window.__stockflowDeferredPrompt;
      setCanInstall(true);
    }

    try {
      if (window.sessionStorage.getItem("stockflow-install-banner-dismissed") === "1") {
        setBannerDismissed(true);
      }
    } catch {
      // Ignore storage failures in locked browser modes.
    }

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;

    const handleDisplayModeChange = () => {
      const nextStandalone =
        isStandaloneDisplayMode() || Boolean(window.__stockflowAppInstalled);
      setIsInstalled(nextStandalone);
      setPlatformInfo(detectPwaPlatform(window.navigator.userAgent, nextStandalone));
      if (nextStandalone) {
        deferredPromptRef.current = null;
        window.__stockflowDeferredPrompt = null;
        setCanInstall(false);
      }
    };

    mediaQuery?.addEventListener?.("change", handleDisplayModeChange);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      deferredPromptRef.current = promptEvent;
      window.__stockflowDeferredPrompt = promptEvent;
      setCanInstall(!isStandaloneDisplayMode());
    };

    const handleEarlyPromptCaptured = () => {
      if (window.__stockflowDeferredPrompt && !isStandaloneDisplayMode()) {
        deferredPromptRef.current = window.__stockflowDeferredPrompt;
        setCanInstall(true);
      }
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
      window.__stockflowDeferredPrompt = null;
      window.__stockflowAppInstalled = true;
      setCanInstall(false);
      setIsInstalled(true);
      setShowInstallHelp(false);
      pushToast({
        type: "success",
        title: "StockFlow installed",
        message: "You can now launch StockFlow directly as a standalone app.",
      });
    };

    const handleOffline = () => {
      setConnectivity("offline");
      pushToast({
        type: "error",
        title: "Connection lost",
        message: "Switched to read-only offline mode. Server actions are disabled.",
      });
    };

    const handleOnline = async () => {
      setConnectivity("reconnecting");
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (res.ok) {
          setConnectivity("online");
          pushToast({
            type: "success",
            title: "Connection restored",
            message: "Live inventory and PostgreSQL transactions are active.",
          });
          return;
        }
      } catch {
        // Connectivity still unreachable.
      }
      setConnectivity(window.navigator.onLine ? "online" : "offline");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("stockflow:beforeinstallprompt", handleEarlyPromptCaptured);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("stockflow:appinstalled", handleAppInstalled);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    // Register Service Worker safely outside SSR.
    let controllerReloadPending = false;
    const handleControllerChange = () => {
      setSwStatus("active");
      if (controllerReloadPending) {
        window.location.reload();
      }
    };

    if (!("serviceWorker" in navigator)) {
      setSwStatus("unsupported");
    } else {
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.active) {
            setSwStatus("active");
          }
          if (registration.waiting) {
            waitingWorkerRef.current = registration.waiting;
            setUpdateAvailable(true);
          }

          navigator.serviceWorker.ready
            .then(() => setSwStatus("active"))
            .catch(() => undefined);

          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "activated") {
                setSwStatus("active");
              }
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                waitingWorkerRef.current = installing;
                setUpdateAvailable(true);
              }
            });
          });
        })
        .catch(() => {
          setSwStatus("error");
        });
    }

    return () => {
      mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("stockflow:beforeinstallprompt", handleEarlyPromptCaptured);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("stockflow:appinstalled", handleAppInstalled);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      }
      controllerReloadPending = false;
    };
  }, [pushToast]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      window.sessionStorage.setItem("stockflow-install-banner-dismissed", "1");
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const promptInstall = useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    const deferred = deferredPromptRef.current ?? window.__stockflowDeferredPrompt ?? null;
    if (!deferred) {
      setShowInstallHelp(true);
      return "unavailable";
    }

    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      deferredPromptRef.current = null;
      window.__stockflowDeferredPrompt = null;
      setCanInstall(false);
      if (choice.outcome === "dismissed") {
        pushToast({
          type: "info",
          title: "Installation dismissed",
          message: "Use the Install App button or browser address bar icon anytime.",
        });
      }
      return choice.outcome;
    } catch {
      setShowInstallHelp(true);
      return "unavailable";
    }
  }, [pushToast]);

  const applyUpdate = useCallback(() => {
    if (waitingWorkerRef.current) {
      waitingWorkerRef.current.postMessage({ type: "SKIP_WAITING" });
    }
    window.location.reload();
  }, []);

  useEffect(() => {
    if (!showInstallHelp) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowInstallHelp(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showInstallHelp]);

  return (
    <PwaContext.Provider
      value={{
        canInstall,
        isInstalled,
        connectivity,
        swStatus,
        platformInfo,
        updateAvailable,
        bannerDismissed,
        showInstallHelp,
        setShowInstallHelp,
        dismissBanner,
        promptInstall,
        applyUpdate,
      }}
    >
      {children}

      {showInstallHelp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowInstallHelp(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 text-[var(--foreground)] shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-cyan-500/35 bg-[#090909]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand/stockflow-mark.png"
                    alt="StockFlow"
                    width={40}
                    height={40}
                    className="h-10 w-10 object-cover"
                  />
                </div>
                <div>
                  <h2 id="pwa-install-guide-title" className="text-base font-semibold">
                    Install StockFlow App
                  </h2>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Standalone desktop &amp; mobile access
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close installation guide"
                onClick={() => setShowInstallHelp(false)}
                className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {platformInfo.platform === "ios" ? (
              <ol className="mt-5 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-xs text-[var(--foreground)]">
                <li className="flex items-start gap-2.5">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    <strong>1. Safari Toolbar:</strong> Tap the <strong>Share</strong> icon at the
                    bottom or top of your iPhone/iPad screen.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    <strong>2. Home Screen:</strong> Scroll down and select{" "}
                    <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    <strong>3. Confirm:</strong> Tap <strong>Add</strong> to launch StockFlow in
                    standalone mode.
                  </span>
                </li>
              </ol>
            ) : platformInfo.platform === "android" ? (
              <ol className="mt-5 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-xs text-[var(--foreground)]">
                <li className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    <strong>1. Chrome Android Menu:</strong> Tap the browser menu button (&#8942;)
                    in the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    <strong>2. Install App:</strong> Choose <strong>Install app</strong> (or{" "}
                    <strong>Add to Home screen</strong>) to create a standalone app launcher.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="mt-5 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-xs text-[var(--muted-foreground)]">
                <p className="flex items-start gap-2 text-[var(--foreground)]">
                  <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    Install StockFlow on Desktop using your browser&apos;s built-in install control
                    if the native prompt was dismissed or suppressed:
                  </span>
                </p>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>Chrome (Desktop):</strong> Click the <em>Install</em> icon on the right
                    side of the address bar, or open Menu (&#8942;) &rarr;{" "}
                    <em>Cast, save, and share</em> &rarr; <em>Install StockFlow</em>.
                  </li>
                  <li>
                    <strong>Microsoft Edge:</strong> Click the <em>App available</em> icon in the
                    address bar or Menu (&hellip;) &rarr; <em>Apps</em> &rarr;{" "}
                    <em>Install StockFlow</em>.
                  </li>
                  <li>
                    <strong>Safari (macOS) / Firefox:</strong> On macOS Safari choose{" "}
                    <em>File &rarr; Add to Dock</em>; on Firefox use Chrome or Edge for full PWA
                    installation.
                  </li>
                </ul>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
              <span className="inline-flex items-center gap-1.5">
                {swStatus === "active" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-cyan-500" />
                )}
                <span>
                  Service Worker:{" "}
                  <strong className="text-[var(--foreground)]">
                    {swStatus === "active"
                      ? "Active"
                      : swStatus === "unsupported"
                        ? "Not Supported"
                        : swStatus === "error"
                          ? "Registration Unavailable"
                          : "Registering..."}
                  </strong>
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                {connectivity === "offline" ? (
                  <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                ) : connectivity === "reconnecting" ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-500" />
                ) : (
                  <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                )}
                {connectivity === "offline"
                  ? "Offline"
                  : connectivity === "reconnecting"
                    ? "Reconnecting..."
                    : "HTTPS Ready"}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              {canInstall && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void promptInstall()}
                  className="text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Install Now
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowInstallHelp(false)}
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}
