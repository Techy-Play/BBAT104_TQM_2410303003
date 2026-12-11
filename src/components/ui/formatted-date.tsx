"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { formatUtcDateTime } from "@/lib/format";

/**
 * Renders an identical deterministic UTC timestamp during SSR and initial client
 * hydration (eliminating React #418 timezone/locale mismatches without
 * `suppressHydrationWarning`), then upgrades cleanly to local browser formatting
 * after mount.
 */
export function FormattedDateTime({ value }: { value: string | Date }): ReactNode {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return formatUtcDateTime(value);
  }

  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return "—";
  }

  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}
