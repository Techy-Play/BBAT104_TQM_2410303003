import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError } from "@/lib/validations";

export async function GET() {
  try {
    await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/warehouses" });
    const [warehouses, categories] = await Promise.all([
      prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, address: true },
      }),
      prisma.category.findMany({
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true },
      }),
    ]);

    return NextResponse.json({ warehouses, categories });
  } catch (error) {
    return handleApiError(error);
  }
}
