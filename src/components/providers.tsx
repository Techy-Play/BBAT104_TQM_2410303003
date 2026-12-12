"use client";

import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { SessionProvider } from "next-auth/react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavigationProgress } from "@/components/navigation-progress";
import { PwaProvider } from "@/components/pwa-provider";

type Theme = "light" | "dark";
type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface AppUiContextValue {
  theme: Theme;
  toggleTheme: () => void;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
}

const AppUiContext = createContext<AppUiContextValue | null>(null);

export function useAppUi() {
  const ctx = useContext(AppUiContext);
  if (!ctx) {
    throw new Error("useAppUi must be used inside Providers.");
  }
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const applyTheme = (next: Theme) => {
      setTheme(next);
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
    };

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const saved = window.localStorage.getItem("stockflow-theme") as Theme | null;
    if (saved === "dark" || saved === "light") {
      applyTheme(saved);
    } else {
      applyTheme(mediaQuery?.matches ? "dark" : "light");
    }

    const handleSystemThemeChange = (event: MediaQueryListEvent) => {
      const explicitSaved = window.localStorage.getItem("stockflow-theme");
      if (explicitSaved !== "dark" && explicitSaved !== "light") {
        applyTheme(event.matches ? "dark" : "light");
      }
    };

    mediaQuery?.addEventListener?.("change", handleSystemThemeChange);
    return () => {
      mediaQuery?.removeEventListener?.("change", handleSystemThemeChange);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "light" ? "dark" : "light";
      window.localStorage.setItem("stockflow-theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
      return next;
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  return (
    <SessionProvider>
      <AppUiContext.Provider value={{ theme, toggleTheme, pushToast }}>
        <PwaProvider>
          <NavigationProgress />
          {children}
        </PwaProvider>
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--popover)] p-3.5 text-[var(--popover-foreground)] shadow-lg"
            >
              {toast.type === "success" && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              )}
              {toast.type === "error" && (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              )}
              {toast.type === "info" && (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--foreground)]">
                  {toast.title}
                </p>
                {toast.message && (
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {toast.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </AppUiContext.Provider>
    </SessionProvider>
  );
}
