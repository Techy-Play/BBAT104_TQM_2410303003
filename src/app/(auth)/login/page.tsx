"use client";

import { Boxes, KeyRound, Lock, Mail, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { useAppUi } from "@/components/providers";
import { LoadingButton } from "@/components/ui/loading";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { ROLE_META } from "@/lib/rbac";
import { loginSchema } from "@/lib/validations";

export default function LoginPage() {
  const router = useRouter();
  const { pushToast } = useAppUi();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
        return;
      }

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
      router.push(safeTarget);
      router.refresh();
    } catch {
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
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="grid w-full max-w-5xl gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Boxes className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                StockFlow
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inventory &amp; Operations Management
              </p>
            </div>
          </div>

          <h2 className="mt-6 text-base font-semibold text-slate-900 dark:text-slate-100">
            Sign in to your account
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Role-based access control enforced server-side across every workflow.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Work Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@stockflow.demo"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <LoadingButton
              type="submit"
              loading={submitting}
              loadingText="Verifying session..."
              className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
            >
              Sign In
            </LoadingButton>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                <KeyRound className="h-3.5 w-3.5" />
                <span>Academic Demonstration Only — Dummy Credentials</span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                Multi-User Demo Accounts (4 Roles)
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                All four accounts share the same Neon PostgreSQL database for BBAT104 live viva
                demonstrations. Click any row to populate the login form.
              </p>
            </div>
          </div>

          <div className="mt-5 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Role</th>
                  <th className="px-3.5 py-2.5 font-semibold">Email &amp; Password</th>
                  <th className="px-3.5 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {DEMO_ACCOUNTS.map((acc) => {
                  const meta = ROLE_META[acc.role];
                  return (
                    <tr
                      key={acc.email}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3.5 py-3 align-top">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {acc.purpose}
                        </p>
                      </td>
                      <td className="px-3.5 py-3 align-top font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        <div>{acc.email}</div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                          {acc.password}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-right align-top">
                        <button
                          type="button"
                          onClick={() => fillDemoAccount(acc.email, acc.password)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Use
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-[11px] text-slate-500 dark:text-slate-400">
            Assigned Quality Goal: <strong className="font-medium">Q13 — Faster Search &amp; Retrieval</strong>{" "}
            | Roll No. <span className="font-mono">2410303003</span>
          </p>
        </div>
      </div>
    </div>
  );
}
