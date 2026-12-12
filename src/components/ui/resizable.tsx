"use client";

import { GripVertical } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { Group, type Layout, Panel, Separator } from "react-resizable-panels";
import { cn } from "@/lib/utils";

export function ResizablePanelGroup({
  className,
  ...props
}: ComponentProps<typeof Group>) {
  return (
    <Group
      className={cn(
        "flex h-full w-full aria-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

export function ResizablePanel({
  className,
  ...props
}: ComponentProps<typeof Panel>) {
  return <Panel className={cn("min-w-0", className)} {...props} />;
}

export function ResizableHandle({
  withHandle,
  className,
  ...props
}: ComponentProps<typeof Separator> & {
  withHandle?: boolean;
}) {
  return (
    <Separator
      className={cn(
        "relative flex w-px shrink-0 items-center justify-center bg-[var(--border)] transition-colors hover:bg-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] data-[separator=active]:bg-[var(--foreground)] aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full",
        "after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:-top-1.5 aria-[orientation=horizontal]:after:-bottom-1.5",
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-6 w-3.5 items-center justify-center rounded-sm border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] shadow-xs">
          <GripVertical className="h-3 w-3" />
        </div>
      )}
    </Separator>
  );
}

/**
 * Hydration-safe desktop-only horizontal resizable split that falls back
 * cleanly to a single-column vertical stack below the `lg` (1024px) breakpoint.
 */
export function ResponsiveResizableSplit({
  storageKey,
  left,
  right,
  defaultLeftPercent = 36,
  minLeftPercent = 22,
  maxLeftPercent = 65,
  minRightPercent = 30,
  leftId = "primary",
  rightId = "secondary",
  className,
}: {
  storageKey: string;
  left: ReactNode;
  right: ReactNode;
  defaultLeftPercent?: number;
  minLeftPercent?: number;
  maxLeftPercent?: number;
  minRightPercent?: number;
  leftId?: string;
  rightId?: string;
  className?: string;
}) {
  const [isDesktop, setIsDesktop] = useState(false);
  const [savedLayout, setSavedLayout] = useState<Layout | undefined>(undefined);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);

    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Layout;
        if (
          parsed &&
          typeof parsed[leftId] === "number" &&
          typeof parsed[rightId] === "number"
        ) {
          setSavedLayout(parsed);
        }
      }
    } catch {
      // Ignore malformed stored layout
    }

    return () => mq.removeEventListener("change", sync);
  }, [storageKey, leftId, rightId]);

  if (!isDesktop) {
    return (
      <div className={cn("flex flex-col gap-5", className)}>
        <div className="min-w-0">{left}</div>
        <div className="min-w-0">{right}</div>
      </div>
    );
  }

  const defaultRightPercent = Math.max(minRightPercent, 100 - defaultLeftPercent);

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      defaultLayout={
        savedLayout ?? {
          [leftId]: defaultLeftPercent,
          [rightId]: defaultRightPercent,
        }
      }
      onLayoutChanged={(layout: Layout) => {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(layout));
        } catch {
          // Ignore quota errors
        }
      }}
      className={cn("items-stretch gap-0", className)}
    >
      <ResizablePanel
        id={leftId}
        defaultSize={`${defaultLeftPercent}%`}
        minSize={`${minLeftPercent}%`}
        maxSize={`${maxLeftPercent}%`}
        className="pr-2.5"
      >
        {left}
      </ResizablePanel>

      <ResizableHandle withHandle aria-label="Resize workspace panels" />

      <ResizablePanel
        id={rightId}
        defaultSize={`${defaultRightPercent}%`}
        minSize={`${minRightPercent}%`}
        className="pl-2.5"
      >
        {right}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
