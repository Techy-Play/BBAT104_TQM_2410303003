"use client";

import { KeyRound, Lock, Mail, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useEffect, useState } from "react";
import { notifyNavigationStart } from "@/components/navigation-progress";
import { useAppUi } from "@/components/providers";
import { usePwaOptional } from "@/components/pwa-provider";
import { InstallPwaButton } from "@/components/pwa-controls";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LoadingButton } from "@/components/ui/loading";
import type { DemoAccountSpec } from "@/lib/demo-accounts";
import { ROLE_META } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { loginSchema } from "@/lib/validations";

interface LoginFormProps extends React.ComponentProps<"div"> {
  showDemoPanel: boolean;
  demoAccounts?: readonly DemoAccountSpec[];
  installSlot?: React.ReactNode;
}

export function LoginForm({
  showDemoPanel,
  demoAccounts = [],
  installSlot,
  className,
  ...props
}: LoginFormProps) {
  const router = useRouter();
  const { pushToast } = useAppUi();
  const { isInstalled } = usePwaOptional();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!redirecting) {
      setStageIndex(0);
      return;
    }
    const stageTimer = window.setInterval(() => {
      setStageIndex((prev) => (prev < 2 ? prev + 1 : prev));
    }, 900);
    const safetyTimer = window.setTimeout(() => {
      setRedirecting(false);
    }, 15000);
    return () => {
      window.clearInterval(stageTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [redirecting]);

  const loadingStages = [
    "Session verified — preparing workspace...",
    "Syncing role permissions & navigation...",
    "Loading dashboard & live inventory metrics...",
  ];

  const hasDemoAccounts = showDemoPanel && demoAccounts.length > 0;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid login credentials.";
      setErrorMessage(firstIssue);
      return;
    }

    setSubmitting(true);
    try {
      const result = await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
      });

      if (!result || result.error) {
        setErrorMessage("Invalid email, password, or inactive account.");
        setSubmitting(false);
        return;
      }

      setRedirecting(true);
      pushToast({
        type: "success",
        title: "Signed in to StockFlow",
        message: `Authenticated as ${parsed.data.email}`,
      });
      const params = new URLSearchParams(window.location.search);
      const rawCallback = params.get("callbackUrl") ?? "/";
      const safeTarget =
        rawCallback.startsWith("/") && !rawCallback.startsWith("//")
          ? rawCallback
          : "/";
      notifyNavigationStart(safeTarget);
      router.push(safeTarget);
      router.refresh();
    } catch {
      setRedirecting(false);
      setErrorMessage("Unable to sign in right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount(demoEmail: string, demoPassword: string) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setErrorMessage(null);
  }

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-full min-w-0 flex-col gap-6",
        hasDemoAccounts ? "max-w-5xl" : "max-w-sm",
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          "grid w-full min-w-0 gap-6 transition-all duration-200",
          hasDemoAccounts ? "lg:grid-cols-12 lg:items-start" : "grid-cols-1",
          redirecting && "pointer-events-none scale-[0.99] opacity-40",
        )}
      >
        <div
          className={cn(
            "min-w-0 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-8 shadow-sm",
            hasDemoAccounts ? "lg:col-span-5" : "w-full",
          )}
        >
          <form onSubmit={handleSubmit}>
            <FieldGroup className="gap-5">
              <div className="flex flex-col items-center gap-2 text-center">
                <div className="flex flex-col items-center gap-2 font-medium">
                  <div className="flex size-12 items-center justify-center overflow-hidden rounded-xl border border-cyan-500/35 bg-[#090909] shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/brand/stockflow-mark.png"
                      alt="StockFlow"
                      width={48}
                      height={48}
                      className="size-12 object-cover"
                    />
                  </div>
                  <span className="sr-only">StockFlow</span>
                </div>
                <h1 className="text-xl font-bold tracking-tight text-[var(--foreground)]">
                  Welcome to StockFlow
                </h1>
                <FieldDescription className="text-xs text-[var(--muted-foreground)]">
                  Sign in to your account — server-enforced RBAC across inventory &amp; TQM workflows.
                </FieldDescription>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Field>
                <FieldLabel
                  htmlFor="email"
                  className="text-xs font-medium text-[var(--foreground)]"
                >
                  Username or Work Email
                </FieldLabel>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
                  <Input
                    id="email"
                    name="email"
                    type="text"
                    autoComplete="username"
                    placeholder="mega3ac or name@stockflow.demo"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="border-[var(--border)] bg-[var(--input)] pl-9 text-sm text-[var(--foreground)]"
                  />
                </div>
              </Field>

              <Field>
                <FieldLabel
                  htmlFor="password"
                  className="text-xs font-medium text-[var(--foreground)]"
                >
                  Password
                </FieldLabel>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted-foreground)]" />
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="border-[var(--border)] bg-[var(--input)] pl-9 text-sm text-[var(--foreground)]"
                  />
                </div>
              </Field>

              <Field>
                <LoadingButton
                  type="submit"
                  loading={submitting || redirecting}
                  loadingText={redirecting ? "Loading workspace..." : "Verifying session..."}
                  className="h-9 w-full rounded-md bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
                >
                  Sign In
                </LoadingButton>
              </Field>

              {!isInstalled &&
                (installSlot ? (
                  <>
                    <FieldSeparator>Desktop &amp; Mobile App</FieldSeparator>
                    <div>{installSlot}</div>
                  </>
                ) : (
                  <>
                    <FieldSeparator>Desktop &amp; Mobile App</FieldSeparator>
                    <InstallPwaButton variant="login" />
                  </>
                ))}
            </FieldGroup>
          </form>

          <FieldDescription className="mt-5 px-2 text-center text-[11px] text-[var(--muted-foreground)]">
            StockFlow Intelligent Inventory &amp; Operations Management System (BBAT104 Q13).
          </FieldDescription>
        </div>

        {hasDemoAccounts && (
          <div className="min-w-0 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-7 shadow-sm lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Academic Evaluation Only — Hidden in Production</span>
                </div>
                <h2 className="mt-3 text-base font-semibold text-[var(--foreground)]">
                  Multi-User Demo Accounts ({demoAccounts.length} Roles)
                </h2>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  Each demo persona enforces isolated role-based dashboards, navigation, and server RBAC.
                  Click <strong>Use</strong> to autofill the sign-in form.
                </p>
              </div>
            </div>

            <div className="mt-4 max-h-[420px] w-full max-w-full overflow-x-auto overflow-y-auto rounded-lg border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--muted)] text-[var(--muted-foreground)]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Stakeholder Role</th>
                    <th className="px-3.5 py-2.5 font-semibold">Username &amp; Password</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {demoAccounts.map((acc) => {
                    const meta = ROLE_META[acc.role] ?? ROLE_META.CUSTOM;
                    return (
                      <tr
                        key={acc.username}
                        className="transition-colors hover:bg-[var(--accent)]"
                      >
                        <td className="px-3.5 py-3 align-top">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                            {acc.purpose}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 align-top font-mono text-[11px] text-[var(--foreground)]">
                          <div className="font-semibold">{acc.username}</div>
                          <div className="break-all text-[10px] text-[var(--muted-foreground)]">
                            {acc.email}
                          </div>
                          <div className="mt-0.5 text-[var(--muted-foreground)]">
                            {acc.password}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 text-right align-top">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => fillDemoAccount(acc.username, acc.password)}
                            className="h-7 border-[var(--border)] bg-[var(--secondary)] px-2.5 text-[11px] text-[var(--foreground)] hover:bg-[var(--accent)]"
                          >
                            Use
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="mt-4 text-[11px] text-[var(--muted-foreground)]">
              Assigned Quality Goal:{" "}
              <strong className="font-medium text-[var(--foreground)]">
                Q13 — Faster Search &amp; Retrieval
              </strong>{" "}
              | Roll No. <span className="font-mono">2410303003</span>
            </p>
          </div>
        )}
      </div>
      {redirecting && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading dashboard"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--background)]/80 px-4 backdrop-blur-md transition-opacity duration-200"
        >
          <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-7 py-6 text-center shadow-xl animate-[sf-fade-in_220ms_cubic-bezier(0.16,1,0.3,1)_both]">
            <div className="relative flex size-16 items-center justify-center">
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-cyan-500/30 animate-[sf-pulse-ring_1.8s_ease-in-out_infinite]"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-[var(--border)] border-t-cyan-400 border-r-cyan-400/40 animate-[sf-orbit_0.95s_linear_infinite]"
              />
              <div className="flex size-11 items-center justify-center overflow-hidden rounded-xl border border-cyan-500/30 bg-[#090909] shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/stockflow-mark.png"
                  alt="StockFlow"
                  width={44}
                  height={44}
                  className="size-11 object-cover"
                />
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-sm font-semibold tracking-tight text-[var(--foreground)]">
                Opening StockFlow
              </p>
              <p className="min-h-[16px] text-xs text-[var(--muted-foreground)] transition-opacity duration-200">
                {loadingStages[stageIndex]}
              </p>
            </div>

            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--secondary)]">
              <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-cyan-500/60 via-cyan-400 to-cyan-500/60 animate-[sf-shimmer-bar_1.35s_ease-in-out_infinite]" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
