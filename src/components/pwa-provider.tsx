"use client";

import { Download, Info, RefreshCw, Share, Smartphone, Wifi, WifiOff, X } from "lucide-react";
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

export type ConnectivityState = "online" | "offline" | "reconnecting";

export interface PwaContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  connectivity: ConnectivityState;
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
  const [platformInfo, setPlatformInfo] = useState<PwaPlatformInfo>(DEFAULT_PLATFORM_INFO);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  useEffect(() => {
    const standalone = isStandaloneDisplayMode();
    setIsInstalled(standalone);
    setPlatformInfo(detectPwaPlatform(window.navigator.userAgent, standalone));
    setConnectivity(window.navigator.onLine ? "online" : "offline");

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
      const nextStandalone = isStandaloneDisplayMode();
      setIsInstalled(nextStandalone);
      setPlatformInfo(detectPwaPlatform(window.navigator.userAgent, nextStandalone));
      if (nextStandalone) {
        deferredPromptRef.current = null;
        setCanInstall(false);
      }
    };

    mediaQuery?.addEventListener?.("change", handleDisplayModeChange);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      setCanInstall(!isStandaloneDisplayMode());
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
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
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    // Register Service Worker safely outside SSR.
    let controllerReloadPending = false;
    const handleControllerChange = () => {
      if (controllerReloadPending) {
        window.location.reload();
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.waiting) {
            waitingWorkerRef.current = registration.waiting;
            setUpdateAvailable(true);
          }

          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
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
          // Service worker registration failed cleanly without interrupting app operation.
        });
    }

    return () => {
      mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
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
    const deferred = deferredPromptRef.current;
    if (!deferred) {
      setShowInstallHelp(true);
      return "unavailable";
    }

    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      deferredPromptRef.current = null;
      setCanInstall(false);
      if (choice.outcome === "dismissed") {
        pushToast({
          type: "info",
          title: "Installation dismissed",
          message: "You can install StockFlow anytime from your browser address bar.",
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

  return (
    <PwaContext.Provider
      value={{
        canInstall,
        isInstalled,
        connectivity,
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
                    1. Tap the <strong>Share</strong> icon in the Safari toolbar at the bottom or
                    top of your screen.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    2. Scroll down and select <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    3. Tap <strong>Add</strong> to install StockFlow in standalone mode.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="mt-5 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 text-xs text-[var(--muted-foreground)]">
                <p className="flex items-start gap-2 text-[var(--foreground)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                  <span>
                    Your current browser session did not expose a one-click install prompt yet.
                  </span>
                </p>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>Chrome / Edge (Desktop):</strong> Click the install app icon in the
                    right edge of the address bar or open Browser Menu &rarr;{" "}
                    <em>Install StockFlow</em>.
                  </li>
                  <li>
                    <strong>Chrome (Android):</strong> Tap the browser menu (&vellip;) &rarr;{" "}
                    <em>Install app</em> or <em>Add to Home screen</em>.
                  </li>
                  <li>
                    <strong>Firefox / Desktop Safari:</strong> Use a Chromium browser or Safari on
                    iOS/macOS Dock (&ldquo;Add to Dock&rdquo;) for native PWA installation.
                  </li>
                </ul>
              </div>
            )}

            <div className="mt-5 flex items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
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
                    : "HTTPS / App Ready"}
              </span>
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
