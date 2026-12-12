"use client";

import { Slot } from "@radix-ui/react-slot";
import { PanelLeft } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const SIDEBAR_STORAGE_KEY = "stockflow-sidebar-open";

interface SidebarContextValue {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
  openMobile: boolean;
  setOpenMobile: (value: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar() {
  const ctx = useContext(SidebarContext);
  if (!ctx) {
    throw new Error("useSidebar must be used within a SidebarProvider.");
  }
  return ctx;
}

export function SidebarProvider({
  defaultOpen = true,
  className,
  children,
}: {
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpenState] = useState(defaultOpen);
  const [openMobile, setOpenMobile] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === "true") setOpenState(true);
    if (saved === "false") setOpenState(false);

    const media = window.matchMedia("(max-width: 767px)");
    const syncMobile = () => setIsMobile(media.matches);
    syncMobile();
    media.addEventListener("change", syncMobile);
    return () => media.removeEventListener("change", syncMobile);
  }, []);

  const setOpen = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setOpenState((prev) => {
        const next = typeof value === "function" ? value(prev) : value;
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
        return next;
      });
    },
    [],
  );

  const toggleSidebar = useCallback(() => {
    if (isMobile) {
      setOpenMobile((prev) => !prev);
    } else {
      setOpen((prev) => !prev);
    }
  }, [isMobile, setOpen]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const value = useMemo<SidebarContextValue>(
    () => ({
      state: open ? "expanded" : "collapsed",
      open,
      setOpen,
      openMobile,
      setOpenMobile,
      isMobile,
      toggleSidebar,
    }),
    [open, setOpen, openMobile, isMobile, toggleSidebar],
  );

  return (
    <SidebarContext.Provider value={value}>
      <TooltipProvider delayDuration={120}>
        <div
          data-sidebar-state={value.state}
          className={cn(
            "flex min-h-screen w-full bg-[var(--background)] text-[var(--foreground)]",
            className,
          )}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  );
}

export function Sidebar({
  collapsible = "icon",
  className,
  children,
}: {
  collapsible?: "icon" | "offcanvas" | "none";
  className?: string;
  children: React.ReactNode;
}) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar();
  const isCollapsed = collapsible === "icon" && state === "collapsed";

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">StockFlow Navigation</SheetTitle>
          <SheetDescription className="sr-only">
            Primary application module links and account controls
          </SheetDescription>
          <div className="flex h-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <aside
      data-state={state}
      data-collapsible={collapsible}
      className={cn(
        "group/sidebar relative hidden shrink-0 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] text-[var(--sidebar-foreground)] transition-[width] duration-150 ease-out md:sticky md:top-0 md:flex md:h-screen",
        isCollapsed ? "w-[3.4rem]" : "w-64",
        className,
      )}
    >
      {children}
    </aside>
  );
}

export function SidebarHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center border-b border-[var(--sidebar-border)] px-3",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarContent({
  className,
  ...props
}: ComponentProps<"nav">) {
  return (
    <nav
      aria-label="Primary Navigation"
      className={cn(
        "flex-1 space-y-3 overflow-y-auto overflow-x-hidden bg-[var(--sidebar)] px-2 py-3 [color-scheme:light] dark:[color-scheme:dark]",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarGroup({
  className,
  ...props
}: ComponentProps<"div">) {
  return <div className={cn("space-y-1", className)} {...props} />;
}

export function SidebarGroupLabel({
  className,
  ...props
}: ComponentProps<"div">) {
  const { state, isMobile } = useSidebar();
  if (!isMobile && state === "collapsed") {
    return <div className="mx-auto my-1 h-px w-6 bg-[var(--sidebar-border)]" aria-hidden="true" />;
  }
  return (
    <div
      className={cn(
        "px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarGroupContent({
  className,
  ...props
}: ComponentProps<"div">) {
  return <div className={cn("space-y-0.5", className)} {...props} />;
}

export function SidebarMenu({
  className,
  ...props
}: ComponentProps<"ul">) {
  return <ul className={cn("space-y-0.5", className)} {...props} />;
}

export function SidebarMenuItem({
  className,
  ...props
}: ComponentProps<"li">) {
  return <li className={cn("list-none", className)} {...props} />;
}

export interface SidebarMenuButtonProps extends ComponentProps<"button"> {
  asChild?: boolean;
  isActive?: boolean;
  tooltip?: string;
}

export function SidebarMenuButton({
  asChild = false,
  isActive = false,
  tooltip,
  className,
  children,
  ...props
}: SidebarMenuButtonProps) {
  const { state, isMobile } = useSidebar();
  const isCollapsed = !isMobile && state === "collapsed";
  const Comp = asChild ? Slot : "button";

  const buttonEl = (
    <Comp
      data-active={isActive}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-ring)]",
        isCollapsed && "justify-center px-0",
        isActive
          ? "bg-[var(--sidebar-primary)] text-[var(--sidebar-primary-foreground)] shadow-xs"
          : "text-[var(--muted-foreground)] hover:bg-[var(--sidebar-accent)] hover:text-[var(--sidebar-accent-foreground)]",
        className,
      )}
      {...props}
    >
      {children}
    </Comp>
  );

  if (!tooltip || !isCollapsed) {
    return buttonEl;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{buttonEl}</TooltipTrigger>
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export function SidebarFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "shrink-0 border-t border-[var(--sidebar-border)] p-2.5",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarRail({
  className,
  ...props
}: ComponentProps<"button">) {
  const { toggleSidebar, state } = useSidebar();
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-label={state === "collapsed" ? "Expand sidebar" : "Collapse sidebar"}
      title="Toggle sidebar (Ctrl+B)"
      className={cn(
        "absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-ew-resize transition-colors hover:bg-[var(--muted-foreground)]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-ring)] md:block",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarInset({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col bg-[var(--background)]",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarTrigger({
  className,
  ...props
}: ComponentProps<typeof Button>) {
  const { toggleSidebar, state, isMobile, openMobile } = useSidebar();
  const label = isMobile
    ? openMobile
      ? "Close navigation menu"
      : "Open navigation menu"
    : state === "collapsed"
      ? "Expand sidebar"
      : "Collapse sidebar";

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={toggleSidebar}
      aria-label={label}
      title={`${label} (Ctrl+B)`}
      className={cn("h-8 w-8 shrink-0", className)}
      {...props}
    >
      <PanelLeft className="h-4 w-4" />
    </Button>
  );
}
