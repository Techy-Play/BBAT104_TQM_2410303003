import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AuthError, requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let actor;
  try {
    actor = await requireAuth(undefined, {
      resource: "LAYOUT /(dashboard)",
      allowPendingPasswordReset: true,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/api/auth/session-reset");
    }
    throw error;
  }

  return (
    <AppShell
      user={{
        id: actor.id,
        name: actor.name,
        email: actor.email,
        username: actor.username,
        role: actor.role,
        roleLabel: actor.roleLabel,
        defaultRoute: actor.defaultRoute,
        permissions: actor.permissions,
        mustChangePassword: actor.mustChangePassword,
      }}
    >
      {children}
    </AppShell>
  );
}
