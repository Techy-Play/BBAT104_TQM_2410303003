"use client";

import { useEffect, useState } from "react";
import { LoadingButton } from "@/components/ui/loading";

interface RejectReasonDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  confirmLabel?: string;
  loading: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<string | null>;
}

export function RejectReasonDialog({
  open,
  title,
  subtitle,
  confirmLabel = "Confirm Rejection",
  loading,
  onClose,
  onConfirm,
}: RejectReasonDialogProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setReason("");
      setError(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setError("Enter a meaningful rejection reason (at least 5 characters).");
      return;
    }
    setError(null);
    const serverError = await onConfirm(trimmed);
    if (serverError) {
      setError(serverError);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-dialog-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
      >
        <div>
          <h3 id="reject-dialog-title" className="text-base font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">{subtitle}</p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700 dark:text-[#F5F5F5]">
            Rejection Reason * (min 5 characters)
          </label>
          <textarea
            rows={3}
            required
            autoFocus
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Explain why this request is being rejected..."
            className="mt-1.5 w-full rounded-md border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-[#292929] dark:bg-[#111111] dark:text-[#F5F5F5]"
          />
          {error && (
            <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-[#292929] dark:text-[#F5F5F5] dark:hover:bg-[#242424]"
          >
            Cancel
          </button>
          <LoadingButton
            type="submit"
            loading={loading}
            loadingText="Submitting..."
            className="rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
          >
            {confirmLabel}
          </LoadingButton>
        </div>
      </form>
    </div>
  );
}
