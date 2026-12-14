import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import {
  createSupplierDispatchSchema,
  handleApiError,
  jsonError,
} from "@/lib/validations";
import {
  DomainConflictError,
  generateDocumentNumber,
} from "@/server/stock-engine";
import { notifyRoles, notifySupplierUsers } from "@/server/notifications";
import { runReliableTransaction } from "@/server/db-tx";

export async function GET() {
  try {
    const actor = await requireAuth(
      [PERMISSIONS.SUPPLIER_PORTAL_VIEW, PERMISSIONS.PURCHASING_VIEW],
      { resource: "GET /api/supplier/dispatches" },
    );

    const isExternalSupplier =
      actor.role === "SUPPLIER" || actor.permissions.includes(PERMISSIONS.SUPPLIER_PORTAL_VIEW);

    // External suppliers must ONLY see POs and dispatches bound to their linked supplierId
    if (isExternalSupplier && !actor.permissions.includes(PERMISSIONS.PURCHASING_VIEW)) {
      if (!actor.supplierId) {
        return NextResponse.json({
          supplier: null,
          purchaseOrders: [],
          dispatches: [],
          warning: "Account is not yet linked to a supplier organization by an Administrator.",
        });
      }

      const [supplier, purchaseOrders, dispatches] = await Promise.all([
        prisma.supplier.findUnique({
          where: { id: actor.supplierId },
          select: { id: true, code: true, name: true, email: true, status: true, leadTimeDays: true },
        }),
        prisma.purchaseOrder.findMany({
          where: { supplierId: actor.supplierId },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            poNumber: true,
            status: true,
            expectedDeliveryDate: true,
            totalAmount: true,
            createdAt: true,
            warehouse: { select: { code: true, name: true } },
            items: {
              select: {
                id: true,
                orderedQty: true,
                receivedAcceptedQty: true,
                unitCost: true,
                product: { select: { sku: true, name: true, unit: true } },
              },
            },
          },
        }),
        prisma.supplierDispatch.findMany({
          where: { supplierId: actor.supplierId },
          orderBy: { createdAt: "desc" },
          include: {
            po: { select: { poNumber: true, status: true } },
          },
        }),
      ]);

      return NextResponse.json({ supplier, purchaseOrders, dispatches });
    }

    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
    const dispatches = await prisma.supplierDispatch.findMany({
      where: storeId ? { storeId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        supplier: { select: { code: true, name: true } },
        po: { select: { poNumber: true, status: true } },
        submittedBy: { select: { name: true, email: true } },
      },
    });

    return NextResponse.json({ supplier: null, purchaseOrders: [], dispatches });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.SUPPLIER_DISPATCH_CREATE, {
      resource: "POST /api/supplier/dispatches",
    });

    if (!actor.supplierId) {
      return jsonError(
        "Your account is not linked to a supplier organization. Contact Store Administrator.",
        403,
      );
    }

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`sup-dispatch:${actor.id}`, 20, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many dispatch notifications submitted. Please wait shortly.", 429);
    }

    const body = await request.json();
    const parsed = createSupplierDispatchSchema.parse(body);
    const idempotencyKey = parsed.idempotencyKey ?? `DSP-${randomUUID()}`;

    const existing = await prisma.supplierDispatch.findFirst({
      where: { idempotencyKey },
      select: { id: true, dispatchNumber: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: `Duplicate dispatch notice (${existing.dispatchNumber}).` },
        { status: 409 },
      );
    }

    // Strict ownership verification: vendor can ONLY submit against POs assigned to their supplierId
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: parsed.poId },
      select: { id: true, storeId: true, poNumber: true, supplierId: true, status: true },
    });

    if (!po || po.supplierId !== actor.supplierId) {
      await prisma.auditLog.create({
        data: {
          entityType: "SECURITY",
          entityId: parsed.poId,
          action: "AUTH_DENIED",
          actorId: actor.id,
          ipAddress,
          reason: `Supplier ${actor.supplierId} attempted dispatch against unowned or missing PO ${parsed.poId}`,
        },
      });
      return jsonError("Purchase Order not found for your supplier organization.", 403);
    }

    if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED") {
      throw new DomainConflictError(
        `Dispatch notification is only allowed for APPROVED or PARTIALLY_RECEIVED orders (current: ${po.status}).`,
      );
    }

    const dispatchNumber = generateDocumentNumber("DSP");

    // IMPORTANT: Never modifies StockBalance or StockMovement. Stock increases ONLY after internal GRN receiving!
    const created = await runReliableTransaction(async (tx) => {
      const dispatch = await tx.supplierDispatch.create({
        data: {
          storeId: po.storeId,
          dispatchNumber,
          poId: po.id,
          supplierId: actor.supplierId!,
          submittedById: actor.id,
          carrier: parsed.carrier,
          trackingRef: parsed.trackingRef,
          dispatchQtyInfo: parsed.dispatchQtyInfo,
          notes: parsed.notes || null,
          status: "SUBMITTED",
          idempotencyKey,
        },
        include: {
          po: { select: { poNumber: true, status: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "SupplierDispatch",
          entityId: dispatch.id,
          action: "SUPPLIER_DISPATCH_SUBMITTED",
          actorId: actor.id,
          ipAddress,
          reason: `Supplier submitted dispatch ${dispatch.dispatchNumber} for PO ${po.poNumber} (awaiting internal GRN verification; zero stock added)`,
          afterJson: {
            dispatchNumber: dispatch.dispatchNumber,
            poNumber: po.poNumber,
            carrier: dispatch.carrier,
            trackingRef: dispatch.trackingRef,
          },
        },
      });

      return dispatch;
    });

    await notifyRoles(["STOREKEEPER", "PURCHASE_MANAGER"], {
      category: "RECEIVING",
      title: "Supplier Dispatch Notice",
      message: `Dispatch ${created.dispatchNumber} submitted for ${po.poNumber} via ${created.carrier} (${created.trackingRef}).`,
      href: "/receiving",
      entityType: "SupplierDispatch",
      entityId: created.id,
      eventKey: `supplier-dispatch-ops:${created.id}`,
    });

    await notifySupplierUsers(actor.supplierId!, {
      category: "SUPPLIER",
      title: "Dispatch Notice Submitted",
      message: `Dispatch ${created.dispatchNumber} for ${po.poNumber} has been recorded.`,
      href: "/portal/supplier",
      entityType: "SupplierDispatch",
      entityId: created.id,
      eventKey: `supplier-dispatch-ack:${created.id}`,
    });

    return NextResponse.json({ dispatch: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
