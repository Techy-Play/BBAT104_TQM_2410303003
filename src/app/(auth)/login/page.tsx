import { LoginForm } from "@/components/login-form";
import { DEMO_ACCOUNTS, isDemoPanelEnabled } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemoPanel =
    isDemoPanelEnabled() || process.env.VERCEL_ENV !== "production";

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-[var(--background)] p-4 sm:p-6 md:p-10">
      <LoginForm
        showDemoPanel={showDemoPanel}
        demoAccounts={showDemoPanel ? DEMO_ACCOUNTS : []}
      />
    </div>
  );
}
