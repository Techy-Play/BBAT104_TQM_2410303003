"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { notifyNavigationFinish } from "@/components/navigation-progress";
import { InlineErrorState } from "@/components/ui/loading";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    notifyNavigationFinish();
  }, [error]);

  return (
    <div className="mx-auto max-w-3xl py-8">
      <InlineErrorState
        title="Unable to load workspace route"
        message={
          error.message ||
          "An unexpected error occurred while loading this page. Try again."
        }
        onRetry={() => {
          reset();
          router.refresh();
        }}
      />
    </div>
  );
}
