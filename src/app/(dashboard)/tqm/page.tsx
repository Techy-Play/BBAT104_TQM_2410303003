import { redirect } from "next/navigation";
import { TqmWorkspace } from "@/components/tqm-workspace";
import { AuthError, requireAuth } from "@/lib/auth";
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
    if (error instanceof AuthError) redirect("/login");
    throw error;
  }

  const initialData = await getTqmOverview();

  return (
    <TqmWorkspace
      userRole={actor.role}
      canWrite={hasPermission(actor.role, PERMISSIONS.TQM_WRITE)}
      initialData={initialData}
    />
  );
}
