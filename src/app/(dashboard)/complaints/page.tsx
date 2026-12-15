import { redirect } from "next/navigation";
import { ComplaintsWorkspace } from "@/components/complaints-workspace";
import { AuthError, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listComplaintsForActor } from "@/server/complaints";

export const dynamic = "force-dynamic";

export default async function ComplaintsPage() {
  let actor;
  try {
    actor = await requireAuth(undefined, { resource: "PAGE /complaints" });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect("/api/auth/session-reset");
    }
    throw error;
  }

  const [initialComplaints, activeStores] = await Promise.all([
    listComplaintsForActor(actor),
    actor.role === "B2B_CUSTOMER" && !actor.storeId
      ? prisma.store.findMany({
          where: { status: "ACTIVE" },
          orderBy: [{ code: "asc" }],
          select: { id: true, code: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  return (
    <ComplaintsWorkspace
      userRole={actor.role}
      userName={actor.name}
      userStoreId={actor.storeId}
      activeStores={activeStores}
      initialComplaints={initialComplaints}
    />
  );
}
