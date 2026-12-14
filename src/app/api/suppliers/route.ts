import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { createSupplierSchema, handleApiError } from "@/lib/validations";
import { createSupplierOp } from "@/server/catalog";

export async function GET(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.SUPPLIER_VIEW, { resource: "GET /api/suppliers" });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim() ?? "";
    const status = searchParams.get("status")?.trim() ?? "ALL";

    const where: Prisma.SupplierWhereInput = {
      ...(storeId ? { storeId } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { contactPerson: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(status !== "ALL" ? { status: status as "ACTIVE" | "INACTIVE" } : {}),
    };

    const suppliers = await prisma.supplier.findMany({
      where,
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: {
        _count: {
          select: { preferredProducts: true, purchaseOrders: true },
        },
        purchaseOrders: {
          select: {
            id: true,
            poNumber: true,
            status: true,
            totalAmount: true,
            createdAt: true,
            goodsReceipts: {
              select: {
                items: {
                  select: {
                    acceptedQty: true,
                    damagedQty: true,
                    rejectedQty: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const formatted = suppliers.map((s) => {
      let acceptedUnits = 0;
      let defectiveUnits = 0;
      let totalOrderValue = 0;

      for (const po of s.purchaseOrders) {
        totalOrderValue += Number(po.totalAmount);
        for (const grn of po.goodsReceipts) {
          for (const item of grn.items) {
            acceptedUnits += item.acceptedQty;
            defectiveUnits += item.damagedQty + item.rejectedQty;
          }
        }
      }

      const totalReceived = acceptedUnits + defectiveUnits;
      const acceptanceRate =
        totalReceived > 0 ? Number(((acceptedUnits / totalReceived) * 100).toFixed(1)) : null;

      return {
        id: s.id,
        code: s.code,
        name: s.name,
        contactPerson: s.contactPerson,
        email: s.email,
        phone: s.phone,
        address: s.address,
        leadTimeDays: s.leadTimeDays,
        status: s.status,
        preferredProductCount: s._count.preferredProducts,
        purchaseOrderCount: s._count.purchaseOrders,
        totalOrderValue: Number(totalOrderValue.toFixed(2)),
        acceptedUnits,
        defectiveUnits,
        acceptanceRate,
        createdAt: s.createdAt.toISOString(),
      };
    });

    return NextResponse.json({ suppliers: formatted });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.SUPPLIER_WRITE, {
      resource: "POST /api/suppliers",
    });

    const body = await request.json();
    const parsed = createSupplierSchema.parse(body);
    const supplier = await createSupplierOp(actor, parsed);

    return NextResponse.json({ supplier }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
