import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { updateComplaintStatus } from "@/server/complaints";

const updateComplaintSchema = z.object({
  status: z.enum(["OPEN", "IN_REVIEW", "RESOLVED", "CLOSED"]),
  resolutionNote: z.string().trim().max(1000).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(undefined, { resource: "PATCH /api/complaints/[id]" });
    const { id } = await context.params;
    const body = updateComplaintSchema.parse(await request.json());
    const complaint = await updateComplaintStatus(actor, id, body);
    return NextResponse.json({ complaint });
  } catch (error) {
    return handleApiError(error);
  }
}
