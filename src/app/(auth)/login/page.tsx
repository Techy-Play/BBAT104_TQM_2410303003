import { LoginForm } from "@/components/login-form";
import { LoginLandingShowcase } from "@/components/login-landing-showcase";
import { DEMO_ACCOUNTS, shouldRenderDemoPanel } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemoPanel = shouldRenderDemoPanel();

  return (
    <div className="bg-[var(--background)] px-4 sm:px-6 md:px-10">
      <section
        id="login-top"
        className="mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col items-center justify-center py-6 sm:py-10"
      >
        <LoginForm
          showDemoPanel={showDemoPanel}
          demoAccounts={showDemoPanel ? DEMO_ACCOUNTS : []}
        />
        <a
          href="#explore-stockflow"
          className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
        >
          <span>Scroll to explore StockFlow features</span>
          <span aria-hidden="true">↓</span>
        </a>
      </section>
      <LoginLandingShowcase />
    </div>
  );
}
