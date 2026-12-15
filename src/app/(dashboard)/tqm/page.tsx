import { redirect } from "next/navigation";
import { ForbiddenCard } from "@/components/forbidden-card";
import { TqmWorkspace } from "@/components/tqm-workspace";
import { AuthError, ForbiddenError, requireAuth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/rbac";
import { getTqmOverview } from "@/server/tqm";

export const dynamic = "force-dynamic";

export default async function TqmPage() {
  let actor;
  try {
    actor = await requireAuth(PERMISSIONS.TQM_VIEW, {
      resource: "PAGE /tqm",
    });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) return <ForbiddenCard message={error.message} />;
    throw error;
  }

  if (!actor.isSuperAdmin) {
    return (
      <ForbiddenCard message="Only the platform owner (Super Admin) can access the TQM & Quality Assurance Hub." />
    );
  }

  const storeId = null;
  const initialData = await getTqmOverview(storeId);

  return (
    <TqmWorkspace
      userRole={actor.role}
      canWrite={hasPermission(actor.role, PERMISSIONS.TQM_WRITE, actor.permissions)}
      initialData={initialData}
    />
  );
}
