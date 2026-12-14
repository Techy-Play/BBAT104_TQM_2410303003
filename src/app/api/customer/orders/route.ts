import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import {
  createCustomerOrderSchema,
  handleApiError,
  jsonError,
  ValidationError,
} from "@/lib/validations";
import { notifyRoles, notifyUsersByIds } from "@/server/notifications";
import {
  generateDocumentNumber,
  InactiveEntityError,
  runStockTransaction,
} from "@/server/stock-engine";

export async function GET() {
  try {
    const actor = await requireAuth(
      [PERMISSIONS.CUSTOMER_PORTAL_VIEW, PERMISSIONS.CUSTOMER_ORDER_MANAGE],
      { resource: "GET /api/customer/orders" },
    );

    const canManageAll = actor.permissions.includes(PERMISSIONS.CUSTOMER_ORDER_MANAGE);
    const storeId = canManageAll && !actor.isSuperAdmin ? requireStoreScope(actor) : null;

    // Mandatory isolation: external B2B customers only see their own orders;
    // store managers only see orders placed against their own store.
    const orders = await prisma.customerOrder.findMany({
      where: canManageAll
        ? storeId
          ? { storeId }
          : undefined
        : { customerId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        customer: { select: { id: true, name: true, email: true, username: true } },
        approvedBy: { select: { id: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
      },
    });

    return NextResponse.json({ orders });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.CUSTOMER_ORDER_CREATE, {
      resource: "POST /api/customer/orders",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`cust-order:${actor.id}`, 20, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many order requests. Please wait shortly.", 429);
    }

    const body = await request.json();
    const parsed = createCustomerOrderSchema.parse(body);
    const idempotencyKey = parsed.idempotencyKey ?? `ORD-${randomUUID()}`;

    const order = await runStockTransaction(async (tx) => {
      const existing = await tx.customerOrder.findUnique({
        where: { idempotencyKey },
        select: { id: true, orderNumber: true },
      });
      if (existing) {
        return tx.customerOrder.findUnique({
          where: { id: existing.id },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true, unit: true } },
              },
            },
          },
        });
      }

      const warehouse = await tx.warehouse.findUnique({
        where: { id: parsed.warehouseId },
        select: {
          id: true,
          isActive: true,
          storeId: true,
          store: { select: { status: true } },
        },
      });
      if (!warehouse || !warehouse.isActive || warehouse.store?.status === "SUSPENDED") {
        throw new InactiveEntityError("Selected fulfillment warehouse or store is inactive.");
      }

      const uniqueIds = Array.from(new Set(parsed.items.map((i) => i.productId)));
      if (uniqueIds.length !== parsed.items.length) {
        throw new ValidationError("Duplicate products in order; combine quantities cleanly.");
      }

      const products = await tx.product.findMany({
        where: { id: { in: uniqueIds }, storeId: warehouse.storeId },
        select: {
          id: true,
          sku: true,
          name: true,
          status: true,
          sellingPrice: true,
          stockBalances: {
            where: { warehouseId: parsed.warehouseId },
            select: { quantityOnHand: true },
          },
        },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      let totalAmount = 0;
      const lines: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        lineTotal: number;
      }> = [];

      for (const item of parsed.items) {
        const prod = productMap.get(item.productId);
        if (!prod) throw new ValidationError(`Product ${item.productId} not found.`);
        if (prod.status !== "ACTIVE") {
          throw new InactiveEntityError(`Product ${prod.sku} is unavailable for ordering.`);
        }
        const available = prod.stockBalances[0]?.quantityOnHand ?? 0;
        if (item.qty > available) {
          throw new ValidationError(
            `Requested ${item.qty} of ${prod.sku}, but only ${available} unit(s) are available in this warehouse.`,
          );
        }
        const unitPrice = Number(prod.sellingPrice);
        const lineTotal = unitPrice * item.qty;
        totalAmount += lineTotal;
        lines.push({
          productId: prod.id,
          qty: item.qty,
          unitPrice,
          lineTotal,
        });
      }

      const orderNumber = generateDocumentNumber("B2B");
      const invoiceNumber = generateDocumentNumber("CINV");

      const created = await tx.customerOrder.create({
        data: {
          storeId: warehouse.storeId,
          buyerStoreId: actor.storeId ?? null,
          orderNumber,
          invoiceNumber,
          customerId: actor.id,
          warehouseId: parsed.warehouseId,
          status: "PENDING_APPROVAL",
          totalAmount,
          notes: parsed.notes || null,
          idempotencyKey,
          items: {
            create: lines,
          },
        },
        include: {
          customer: { select: { id: true, name: true, email: true, username: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "CustomerOrder",
          entityId: created.id,
          action: "CUSTOMER_ORDER_SUBMITTED",
          actorId: actor.id,
          ipAddress,
          reason: `B2B customer placed order ${created.orderNumber} (${lines.length} item(s)) pending internal fulfillment`,
          afterJson: {
            orderNumber: created.orderNumber,
            invoiceNumber: created.invoiceNumber,
            totalAmount,
          },
        },
      });

      return created;
    });

    if (order) {
      await notifyUsersByIds([order.customerId], {
        category: "B2B_ORDER",
        title: "B2B Order Submitted",
        message: `Order ${order.orderNumber} has been received and is pending confirmation.`,
        href: "/portal/customer",
        entityType: "CustomerOrder",
        entityId: order.id,
        eventKey: `b2b-order-created:${order.id}`,
      });

      await notifyRoles(["ADMIN", "INVENTORY_MANAGER", "STOREKEEPER"], {
        storeId: order.storeId,
        category: "B2B_ORDER",
        title: "New B2B Customer Order",
        message: `${order.orderNumber} submitted and awaiting fulfillment.`,
        href: "/inventory",
        entityType: "CustomerOrder",
        entityId: order.id,
        eventKey: `b2b-order-ops:${order.id}`,
        excludeUserId: actor.id,
      });
    }

    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
