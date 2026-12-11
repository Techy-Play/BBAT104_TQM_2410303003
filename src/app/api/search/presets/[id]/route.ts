import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError } from "@/lib/validations";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "DELETE /api/search/presets/[id]",
    });

    const { id } = await context.params;
    const deleted = await prisma.savedSearchPreset.deleteMany({
      where: { id, userId: actor.id },
    });

    if (deleted.count === 0) {
      return jsonError("Saved search preset not found.", 404);
    }

    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}
