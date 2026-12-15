import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/validations";
import { createComplaint, listComplaintsForActor } from "@/server/complaints";

const createComplaintSchema = z.object({
  category: z.enum([
    "PLATFORM_UI_UX",
    "PLATFORM_FUNCTIONALITY",
    "PRODUCT_QUALITY",
    "INVENTORY_INTERNAL",
    "SUPPLIER_PROCUREMENT",
    "STORE_INTERNAL",
    "OTHER",
  ]),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  subject: z.string().trim().min(4, "Subject must be at least 4 characters").max(160),
  description: z.string().trim().min(10, "Description must be at least 10 characters").max(2000),
  relatedEntity: z.string().trim().max(120).optional(),
  storeId: z.string().uuid().optional().nullable(),
});

export async function GET() {
  try {
    const actor = await requireAuth(undefined, { resource: "GET /api/complaints" });
    const complaints = await listComplaintsForActor(actor);
    return NextResponse.json({ complaints });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(undefined, { resource: "POST /api/complaints" });
    const body = createComplaintSchema.parse(await request.json());
    const complaint = await createComplaint(actor, body);
    return NextResponse.json({ complaint }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
