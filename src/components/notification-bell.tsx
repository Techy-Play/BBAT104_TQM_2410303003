"use client";

import { Bell, Check, CheckCheck, Loader2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { getDeviceCache, setDeviceCache } from "@/lib/device-cache";

interface NotificationItem {
  id: string;
  roleContext: string;
  category: string;
  title: string;
  message: string;
  href: string | null;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

function formatRelativeTime(iso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const fetchNotifications = useCallback(async () => {
    const cached = getDeviceCache<{ notifications: NotificationItem[]; unreadCount: number }>(
      "notifications-bell",
    );
    if (cached) {
      setNotifications(cached.notifications);
      setUnreadCount(cached.unreadCount);
      setLoading(false);
    }
    try {
      const res = await fetch("/api/notifications?limit=25", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications: NotificationItem[];
        unreadCount: number;
      };
      const nextList = data.notifications ?? [];
      const nextUnread = data.unreadCount ?? 0;
      setNotifications(nextList);
      setUnreadCount(nextUnread);
      setDeviceCache("notifications-bell", { notifications: nextList, unreadCount: nextUnread }, 30_000);
      setNowMs(Date.now());
    } catch {
      // Keep previous state on transient network hiccups
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    void fetchNotifications();
  }, [fetchNotifications, pathname]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchNotifications();
      }
    }, 20000);

    function handleFocus() {
      void fetchNotifications();
    }

    window.addEventListener("focus", handleFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  async function markOneRead(id: string) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id && !n.isRead ? { ...n, isRead: true } : n)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      await fetch(`/api/notifications/${id}/read`, { method: "PATCH" });
    } catch {
      void fetchNotifications();
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifications/read-all", { method: "POST" });
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
      }
    } finally {
      setMarkingAll(false);
    }
  }

  function handleItemClick(item: NotificationItem) {
    if (!item.isRead) {
      void markOneRead(item.id);
    }
    setOpen(false);
    if (item.href && item.href.startsWith("/")) {
      router.push(item.href);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void fetchNotifications();
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-transparent text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold leading-none text-white shadow-xs">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-xl sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-[var(--foreground)]">Notifications</h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={unreadCount === 0 || markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {markingAll ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckCheck className="h-3 w-3" />
              )}
              Mark all as read
            </button>
          </div>

          <div className="max-h-96 divide-y divide-[var(--border)] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-[var(--muted-foreground)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-[var(--muted-foreground)] opacity-50" />
                <p className="mt-2 text-xs font-medium text-[var(--foreground)]">
                  You&apos;re all caught up
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                  Role-based workflow alerts and stock updates will appear here.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`group flex items-start gap-2.5 px-4 py-3 transition-colors ${
                    n.isRead
                      ? "bg-transparent hover:bg-[var(--accent)]/60"
                      : "bg-sky-50/50 hover:bg-sky-50 dark:bg-sky-950/20 dark:hover:bg-sky-950/35"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleItemClick(n)}
                    className="min-w-0 flex-1 text-left focus:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--foreground)]">
                        {n.title}
                      </span>
                      {!n.isRead && (
                        <span className="shrink-0 rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white">
                          New
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--muted-foreground)]">
                      {n.message}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-[var(--muted-foreground)]">
                      <span className="font-medium text-[var(--foreground)]/80">
                        {n.roleContext}
                      </span>
                      <span>·</span>
                      <span title={n.createdAt}>
                        {nowMs ? formatRelativeTime(n.createdAt, nowMs) : <FormattedDateTime value={n.createdAt} />}
                      </span>
                    </div>
                  </button>

                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void markOneRead(n.id);
                      }}
                      title="Mark as read"
                      aria-label={`Mark "${n.title}" as read`}
                      className="mt-0.5 shrink-0 rounded p-1 text-[var(--muted-foreground)] opacity-75 transition-opacity hover:bg-[var(--accent)] hover:text-[var(--foreground)] group-hover:opacity-100"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="border-t border-[var(--border)] px-4 py-2 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/notifications");
              }}
              className="text-[11px] font-medium text-[var(--foreground)] underline-offset-2 hover:underline"
            >
              Open Notification Centre
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
