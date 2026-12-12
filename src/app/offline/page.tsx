"use client";

import { Database, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export default function OfflineFallbackPage() {
  const [online, setOnline] = useState(false);

  useEffect(() => {
    setOnline(typeof navigator !== "undefined" ? navigator.onLine : false);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  function handleRetry() {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-[#090909] px-4 py-12 text-[#F5F5F5]">
      <div className="w-full max-w-lg rounded-xl border border-[#292929] bg-[#141414] p-7 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-cyan-500/40 bg-[#090909]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/stockflow-mark.png"
                alt="StockFlow"
                width={44}
                height={44}
                className="h-11 w-11 object-cover"
              />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-[#F5F5F5]">
                StockFlow
              </p>
              <p className="text-xs text-[#A3A3A3]">
                Inventory &amp; Operations Management
              </p>
            </div>
          </div>

          <span
            className={
              online
                ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300"
                : "inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300"
            }
          >
            <WifiOff className="h-3.5 w-3.5" />
            {online ? "Signal Detected" : "Offline Mode"}
          </span>
        </div>

        <h1 className="mt-6 text-xl font-semibold tracking-tight text-[#F5F5F5]">
          You are currently offline
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#A3A3A3]">
          StockFlow cannot reach the server right now. Cached application shell assets remain
          available locally, while live operational views require an active connection.
        </p>

        <div className="mt-5 space-y-3 rounded-lg border border-[#292929] bg-[#0D0D0D] p-4 text-xs">
          <div className="flex items-start gap-2.5 text-[#D4D4D4]">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <div>
              <p className="font-medium text-[#F5F5F5]">
                Requires internet connectivity
              </p>
              <p className="mt-0.5 text-[#A3A3A3]">
                Live stock balances, material issues, material returns, GRN receipts, warehouse
                transfers, approvals, reports, and Q13 database searches require PostgreSQL server
                verification and cannot be committed offline.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-[#D4D4D4]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium text-[#F5F5F5]">
                No stale financial or stock data shown
              </p>
              <p className="mt-0.5 text-[#A3A3A3]">
                For ledger integrity and atomic concurrency safety, StockFlow never caches
                authenticated API responses or simulates offline stock transactions.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={handleRetry}
            className="bg-[#F5F5F5] text-[#090909] hover:bg-[#E5E5E5]"
          >
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </Button>

          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center justify-center rounded-md border border-[#292929] bg-[#1B1B1B] px-4 text-xs font-medium text-[#F5F5F5] transition-colors hover:bg-[#242424]"
          >
            Return to Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
