import { LoginForm } from "@/components/login-form";
import { LoginLandingShowcase } from "@/components/login-landing-showcase";
import { DEMO_ACCOUNTS, shouldRenderDemoPanel } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemoPanel = shouldRenderDemoPanel();

  return (
    <div className="min-h-svh bg-[var(--background)] px-4 py-8 sm:px-6 md:px-10">
      <section id="login-top" className="mx-auto flex w-full max-w-5xl flex-col items-center">
        <LoginForm
          showDemoPanel={showDemoPanel}
          demoAccounts={showDemoPanel ? DEMO_ACCOUNTS : []}
        />
      </section>
      <LoginLandingShowcase />
    </div>
  );
}
