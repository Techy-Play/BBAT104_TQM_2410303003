import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createGrnSchema, handleApiError } from "@/lib/validations";
import { createGoodsReceiptOp } from "@/server/procurement";

export async function GET() {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, {
      resource: "GET /api/receiving/grn",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const grns = await prisma.goodsReceipt.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { receivedAt: "desc" },
      take: 40,
      include: {
        po: {
          select: {
            id: true,
            poNumber: true,
            status: true,
            supplier: { select: { code: true, name: true } },
          },
        },
        warehouse: { select: { id: true, code: true, name: true } },
        receivedBy: { select: { id: true, name: true, role: true } },
        verifiedBy: { select: { id: true, name: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
      },
    });

    return NextResponse.json({
      goodsReceipts: grns.map((g) => ({
        ...g,
        receivedAt: g.receivedAt.toISOString(),
        verifiedAt: g.verifiedAt?.toISOString() ?? null,
        items: g.items.map((it) => ({
          ...it,
          expiryDate: it.expiryDate?.toISOString() ?? null,
        })),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.GRN_RECEIVE, {
      resource: "POST /api/receiving/grn",
    });

    const body = await request.json();
    const parsed = createGrnSchema.parse(body);

    const created = await createGoodsReceiptOp(actor, parsed);

    return NextResponse.json(
      {
        goodsReceipt: {
          ...created,
          receivedAt: created.receivedAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
