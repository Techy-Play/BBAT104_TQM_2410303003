import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, resolveMaterialIssueSchema } from "@/lib/validations";
import { resolveMaterialIssueOp } from "@/server/inventory-ops";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.ISSUE_APPROVE, {
      resource: "POST /api/inventory/issues/[id]/resolve",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = resolveMaterialIssueSchema.parse(body);

    const resolved = await resolveMaterialIssueOp(
      actor,
      id,
      parsed.decision,
      parsed.rejectionReason,
    );

    return NextResponse.json({
      issue: {
        ...resolved,
        totalEstimatedValue: Number(resolved.totalEstimatedValue),
        issuedAt: resolved.issuedAt.toISOString(),
        approvedAt: resolved.approvedAt?.toISOString() ?? null,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
