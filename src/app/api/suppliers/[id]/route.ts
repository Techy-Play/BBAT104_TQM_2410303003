import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { handleApiError, jsonError, updateSupplierSchema } from "@/lib/validations";
import { updateSupplierOp } from "@/server/catalog";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.SUPPLIER_VIEW, {
      resource: "GET /api/suppliers/[id]",
    });
    const { id } = await context.params;

    const supplier = await prisma.supplier.findUnique({
      where: { id },
      include: {
        preferredProducts: {
          select: { id: true, sku: true, name: true, status: true, costPrice: true },
        },
        purchaseOrders: {
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            poNumber: true,
            status: true,
            totalAmount: true,
            expectedDeliveryDate: true,
            createdAt: true,
          },
        },
      },
    });

    if (!supplier) {
      return jsonError("Supplier not found.", 404);
    }
    assertRecordStore(actor, supplier.storeId, "supplier");

    return NextResponse.json({
      supplier: {
        ...supplier,
        preferredProducts: supplier.preferredProducts.map((p) => ({
          ...p,
          costPrice: Number(p.costPrice),
        })),
        purchaseOrders: supplier.purchaseOrders.map((po) => ({
          ...po,
          totalAmount: Number(po.totalAmount),
          createdAt: po.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.SUPPLIER_WRITE, {
      resource: "PATCH /api/suppliers/[id]",
    });

    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateSupplierSchema.parse(body);
    const updated = await updateSupplierOp(actor, id, parsed);

    return NextResponse.json({ supplier: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
