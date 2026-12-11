import { LoginForm } from "@/components/login-form";
import { DEMO_ACCOUNTS, isDemoPanelEnabled } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemoPanel = isDemoPanelEnabled();
  return (
    <LoginForm
      showDemoPanel={showDemoPanel}
      demoAccounts={showDemoPanel ? DEMO_ACCOUNTS : []}
    />
  );
}
