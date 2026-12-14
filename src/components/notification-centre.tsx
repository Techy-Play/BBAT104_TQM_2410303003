"use client";

import { Bell, Check, CheckCheck, ChevronLeft, ChevronRight, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { FormattedDateTime } from "@/components/ui/formatted-date";

interface Item {
  id: string;
  roleContext: string;
  category: string;
  title: string;
  message: string;
  href: string | null;
  isRead: boolean;
  createdAt: string;
}

interface HistoryPayload {
  page: number;
  totalPages: number;
  total: number;
  unreadCount: number;
  categories: Array<{ category: string; count: number }>;
  notifications: Item[];
}

export function NotificationCentre() {
  const router = useRouter();
  const [status, setStatus] = useState<"all" | "unread" | "read">("all");
  const [category, setCategory] = useState("ALL");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ status, category, page: String(page), pageSize: "20" });
      if (debouncedQuery) params.set("q", debouncedQuery);
      const res = await fetch(`/api/notifications/history?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load notifications.");
      setData((await res.json()) as HistoryPayload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [status, category, page, debouncedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    await fetch(`/api/notifications/${id}/read`, { method: "PATCH" });
    await load();
  }

  async function markAll() {
    setBusy(true);
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function clearRead() {
    setBusy(true);
    try {
      await fetch("/api/notifications/clear-read", { method: "POST" });
      setPage(1);
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold">
              <Bell className="h-5 w-5" /> Notification Centre
            </h1>
            <p className="text-xs text-[var(--muted-foreground)]">
              Full history of your role-based alerts. {data ? `${data.unreadCount} unread.` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void markAll()}
              disabled={busy || !data || data.unreadCount === 0}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--accent)] disabled:opacity-40"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
            <button
              type="button"
              onClick={() => void clearRead()}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--accent)] disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear read
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notifications..."
            aria-label="Search notifications"
            className="w-56 rounded-md border border-[var(--border)] bg-transparent px-2.5 py-1.5 text-xs"
          />
          <select
            aria-label="Filter by read status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
            className="rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-xs"
          >
            <option value="all">All</option>
            <option value="unread">Unread</option>
            <option value="read">Read</option>
          </select>
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-xs"
          >
            <option value="ALL">All categories</option>
            {data?.categories.map((c) => (
              <option key={c.category} value={c.category}>
                {c.category} ({c.count})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-4 py-10 text-xs text-[var(--muted-foreground)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading notifications...
          </div>
        ) : error ? (
          <div className="px-4 py-10 text-center text-xs">
            <p className="text-rose-600">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-2 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:bg-[var(--accent)]"
            >
              Retry
            </button>
          </div>
        ) : data && data.notifications.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--muted-foreground)]">
            No notifications match the current filters.
          </div>
        ) : (
          data?.notifications.map((n) => (
            <div
              key={n.id}
              className={`flex items-start gap-3 px-4 py-3 ${n.isRead ? "" : "bg-sky-50/50 dark:bg-sky-950/20"}`}
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  if (!n.isRead) void markRead(n.id);
                  if (n.href && n.href.startsWith("/")) router.push(n.href);
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold">{n.title}</span>
                  <span className="rounded bg-[var(--secondary)] px-1.5 py-0.5 text-[9px] font-medium uppercase">
                    {n.category}
                  </span>
                  {!n.isRead && (
                    <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white">
                      New
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">{n.message}</p>
                <p className="mt-1 text-[10px] text-[var(--muted-foreground)]">
                  {n.roleContext} · <FormattedDateTime value={n.createdAt} />
                </p>
              </button>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => void markRead(n.id)}
                  aria-label={`Mark "${n.title}" as read`}
                  className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--accent)]"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--muted-foreground)]">
            Page {data.page} of {data.totalPages} · {data.total} total
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-3 py-1.5 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-3 py-1.5 disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
