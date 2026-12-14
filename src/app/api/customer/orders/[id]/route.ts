import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/rate-limit";
import { assertNotSelfApproval, PERMISSIONS } from "@/lib/rbac";
import {
  handleApiError,
  jsonError,
  resolveCustomerOrderSchema,
  ValidationError,
} from "@/lib/validations";
import { runReliableTransaction } from "@/server/db-tx";
import { notifyUsersByIds } from "@/server/notifications";
import {
  applyStockMovements,
  DomainConflictError,
  runStockTransaction,
} from "@/server/stock-engine";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(PERMISSIONS.CUSTOMER_ORDER_MANAGE, {
      resource: "PATCH /api/customer/orders/[id]",
    });

    const ipAddress = getClientIp(request.headers);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = resolveCustomerOrderSchema.parse(body);

    if (parsed.decision === "REJECT" && (!parsed.rejectionReason || parsed.rejectionReason.length < 5)) {
      throw new ValidationError("Provide a rejection reason of at least 5 characters.");
    }

    const updated = await runStockTransaction(async (tx) => {
      const order = await tx.customerOrder.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              product: { select: { id: true, sku: true, weightedAvgCost: true } },
            },
          },
        },
      });
      if (!order) {
        throw new ValidationError("Customer order not found.");
      }
      assertRecordStore(actor, order.storeId, "customer order");
      if (parsed.decision === "MARK_PAID" || parsed.decision === "WAIVE_PAYMENT") {
        if (order.status !== "FULFILLED") {
          throw new DomainConflictError(
            `Only FULFILLED orders can have payment status updated (current: ${order.status}).`,
          );
        }
        const nextPay = parsed.decision === "MARK_PAID" ? "PAID" : "WAIVED";
        const paidOrder = await tx.customerOrder.update({
          where: { id },
          data: { paymentStatus: nextPay },
        });
        await tx.auditLog.create({
          data: {
            entityType: "CustomerOrder",
            entityId: order.id,
            action: "CUSTOMER_ORDER_PAYMENT_UPDATED",
            actorId: actor.id,
            ipAddress,
            reason: `Marked B2B invoice ${order.invoiceNumber} as ${nextPay}`,
          },
        });
        return paidOrder;
      }

      if (order.status !== "PENDING_APPROVAL") {
        throw new DomainConflictError(`Order ${order.orderNumber} is already ${order.status}.`);
      }

      assertNotSelfApproval(order.customerId, actor.id);

      if (parsed.decision === "REJECT") {
        const rejected = await tx.customerOrder.update({
          where: { id },
          data: {
            status: "REJECTED",
            approvedById: actor.id,
            approvedAt: new Date(),
            rejectionReason: parsed.rejectionReason ?? "Rejected by manager",
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: "CustomerOrder",
            entityId: order.id,
            action: "CUSTOMER_ORDER_REJECTED",
            actorId: actor.id,
            ipAddress,
            reason: parsed.rejectionReason ?? "Rejected by manager",
          },
        });
        return rejected;
      }

      await applyStockMovements(
        tx,
        order.items.map((item) => ({
          productId: item.productId,
          warehouseId: order.warehouseId,
          type: "CUSTOMER_ORDER_OUT",
          quantityDelta: -item.qty,
          unitCost: Number(item.product.weightedAvgCost),
          referenceDocType: "CUSTOMER_ORDER",
          referenceDocId: order.id,
          referenceCode: order.orderNumber,
          reason: `Fulfilled B2B order ${order.orderNumber} (${order.invoiceNumber})`,
          performedById: actor.id,
          approvedById: actor.id,
        })),
      );

      const fulfilled = await tx.customerOrder.update({
        where: { id },
        data: {
          status: "FULFILLED",
          approvedById: actor.id,
          approvedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "CustomerOrder",
          entityId: order.id,
          action: "CUSTOMER_ORDER_FULFILLED",
          actorId: actor.id,
          ipAddress,
          reason: `Approved and fulfilled B2B order ${order.orderNumber} with ledger deduction`,
        },
      });

      return fulfilled;
    });

    if (!updated) {
      return jsonError("Order not found.", 404);
    }

    await notifyUsersByIds([updated.customerId], {
      category: "B2B_ORDER",
      title: "Order Fulfilled & Dispatched",
      message: `Your order ${updated.orderNumber} has been approved and fulfilled.`,
      href: "/portal/customer",
      entityType: "CustomerOrder",
      entityId: updated.id,
      eventKey: `b2b-order-fulfilled:${updated.id}`,
    });

    return NextResponse.json({ order: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(
      [PERMISSIONS.CUSTOMER_PORTAL_VIEW, PERMISSIONS.CUSTOMER_ORDER_MANAGE],
      { resource: "DELETE /api/customer/orders/[id]" },
    );

    const ipAddress = getClientIp(request.headers);
    const { id } = await context.params;

    const existing = await prisma.customerOrder.findUnique({
      where: { id },
      select: { id: true, orderNumber: true, customerId: true, status: true },
    });
    if (!existing) {
      return jsonError("Customer order not found.", 404);
    }

    const canManageAny = actor.permissions.includes(PERMISSIONS.CUSTOMER_ORDER_MANAGE);
    if (!canManageAny && existing.customerId !== actor.id) {
      await prisma.auditLog.create({
        data: {
          entityType: "SECURITY",
          entityId: existing.id,
          action: "AUTH_DENIED",
          actorId: actor.id,
          ipAddress,
          reason: `Customer attempted to cancel unowned order ${existing.orderNumber}`,
        },
      });
      return jsonError("You can only cancel your own organization's orders.", 403);
    }

    const cancelled = await runReliableTransaction(async (tx) => {
      const guard = await tx.customerOrder.updateMany({
        where: { id, status: "PENDING_APPROVAL" },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
        },
      });
      if (guard.count !== 1) {
        throw new DomainConflictError(
          `Only PENDING_APPROVAL orders can be cancelled (current: ${existing.status}).`,
        );
      }

      await tx.auditLog.create({
        data: {
          entityType: "CustomerOrder",
          entityId: existing.id,
          action: "CUSTOMER_ORDER_CANCELLED",
          actorId: actor.id,
          ipAddress,
          reason: `Cancelled pending B2B order ${existing.orderNumber}`,
        },
      });

      return tx.customerOrder.findUniqueOrThrow({ where: { id } });
    });

    await notifyUsersByIds([cancelled.customerId], {
      category: "B2B_ORDER",
      title: "Order Cancelled",
      message: `Order ${cancelled.orderNumber} has been cancelled.`,
      href: "/portal/customer",
      entityType: "CustomerOrder",
      entityId: cancelled.id,
      eventKey: `b2b-order-cancelled:${cancelled.id}`,
    });

    return NextResponse.json({ order: cancelled });
  } catch (error) {
    return handleApiError(error);
  }
}
