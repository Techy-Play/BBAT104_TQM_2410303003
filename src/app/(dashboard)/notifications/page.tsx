import { redirect } from "next/navigation";
import { NotificationCentre } from "@/components/notification-centre";
import { AuthError, requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  try {
    await requireAuth(undefined, { resource: "PAGE /notifications" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    throw error;
  }
  return <NotificationCentre />;
}
