import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createSearchPresetSchema, handleApiError } from "@/lib/validations";

/**
 * Saved Search Presets (PROPOSED 5th Q13 Feature — DEC-11 / EXT-01).
 */
export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "GET /api/search/presets",
    });

    const presets = await prisma.savedSearchPreset.findMany({
      where: { userId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 25,
    });

    return NextResponse.json({
      presets: presets.map((p) => ({
        ...p,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.SEARCH_AND_BENCHMARK, {
      resource: "POST /api/search/presets",
    });

    const body = await request.json();
    const parsed = createSearchPresetSchema.parse(body);

    const preset = await prisma.savedSearchPreset.create({
      data: {
        userId: actor.id,
        name: parsed.name,
        filtersJson: parsed.filtersJson,
        sortBy: parsed.sortBy,
        sortOrder: parsed.sortOrder,
      },
    });

    return NextResponse.json(
      {
        preset: {
          ...preset,
          createdAt: preset.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
