import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import {
  createPosSaleSchema,
  handleApiError,
  jsonError,
  ValidationError,
} from "@/lib/validations";
import { checkAndNotifyLowStock, notifyUsersByIds } from "@/server/notifications";
import {
  applyStockMovements,
  DuplicateIdempotencyError,
  generateDocumentNumber,
  InactiveEntityError,
  runStockTransaction,
} from "@/server/stock-engine";

export async function GET() {
  try {
    const actor = await requireAuth([PERMISSIONS.POS_ACCESS, PERMISSIONS.POS_HISTORY_VIEW], {
      resource: "GET /api/pos/sales",
    });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const canViewAll =
      actor.permissions.includes(PERMISSIONS.ADMIN_AUDIT_VIEW) ||
      actor.permissions.includes(PERMISSIONS.REPORTS_VIEW);

    const sales = await prisma.posSale.findMany({
      where: {
        ...(storeId ? { storeId } : {}),
        ...(canViewAll ? {} : { cashierId: actor.id }),
      },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        cashier: { select: { id: true, name: true, username: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true } },
          },
        },
        returns: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            returnNumber: true,
            reason: true,
            refundAmount: true,
            createdAt: true,
          },
        },
      },
    });

    return NextResponse.json({ sales });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.POS_SELL, {
      resource: "POST /api/pos/sales",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`pos-sale:${actor.id}`, 40, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many billing requests. Please wait a moment.", 429);
    }

    const body = await request.json();
    const parsed = createPosSaleSchema.parse(body);
    const idempotencyKey = parsed.idempotencyKey ?? `POS-${randomUUID()}`;

    const sale = await runStockTransaction(async (tx) => {
      const existing = await tx.posSale.findUnique({
        where: { idempotencyKey },
        select: { id: true, saleNumber: true },
      });
      if (existing) {
        throw new DuplicateIdempotencyError(
          `Duplicate billing submission prevented (${existing.saleNumber}).`,
          existing.id,
          existing.saleNumber,
        );
      }

      const warehouse = await tx.warehouse.findUnique({
        where: { id: parsed.warehouseId },
        select: { id: true, code: true, isActive: true, storeId: true },
      });
      if (!warehouse || !warehouse.isActive) {
        throw new InactiveEntityError("Selected billing warehouse is inactive or does not exist.");
      }
      assertRecordStore(actor, warehouse.storeId, "billing warehouse");

      const uniqueProductIds = Array.from(new Set(parsed.items.map((i) => i.productId)));
      if (uniqueProductIds.length !== parsed.items.length) {
        throw new ValidationError("Duplicate product lines detected in cart; combine quantities instead.");
      }

      const products = await tx.product.findMany({
        where: { id: { in: uniqueProductIds }, storeId: warehouse.storeId },
        select: {
          id: true,
          sku: true,
          name: true,
          status: true,
          sellingPrice: true,
          weightedAvgCost: true,
        },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      let subtotalAmount = 0;
      const lineItems: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        lineTotal: number;
        weightedAvgCost: number;
      }> = [];

      for (const item of parsed.items) {
        const prod = productMap.get(item.productId);
        if (!prod) {
          throw new ValidationError(`Product ${item.productId} not found.`);
        }
        if (prod.status !== "ACTIVE") {
          throw new InactiveEntityError(`Cannot sell inactive product ${prod.sku} (${prod.name}).`);
        }
        const unitPrice = Number(prod.sellingPrice);
        const lineTotal = unitPrice * item.qty;
        subtotalAmount += lineTotal;
        lineItems.push({
          productId: prod.id,
          qty: item.qty,
          unitPrice,
          lineTotal,
          weightedAvgCost: Number(prod.weightedAvgCost),
        });
      }

      const taxRate = Number((parsed.taxRate ?? 0).toFixed(2));
      const taxAmount = Number(((subtotalAmount * taxRate) / 100).toFixed(2));
      const totalAmount = Number((subtotalAmount + taxAmount).toFixed(2));

      const saleNumber = generateDocumentNumber("POS");
      const invoiceNumber = generateDocumentNumber("INV");

      const createdSale = await tx.posSale.create({
        data: {
          storeId: warehouse.storeId,
          saleNumber,
          invoiceNumber,
          warehouseId: parsed.warehouseId,
          customerName: parsed.customerName,
          customerContact: parsed.customerContact || null,
          paymentMethod: parsed.paymentMethod,
          taxRate,
          subtotalAmount,
          taxAmount,
          totalAmount,
          notes: parsed.notes || null,
          cashierId: actor.id,
          idempotencyKey,
          items: {
            create: lineItems.map((l) => ({
              productId: l.productId,
              qty: l.qty,
              unitPrice: l.unitPrice,
              lineTotal: l.lineTotal,
            })),
          },
        },
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, name: true, username: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
          returns: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              returnNumber: true,
              reason: true,
              refundAmount: true,
              createdAt: true,
            },
          },
        },
      });

      // Atomic stock deduction via immutable StockMovement ledger (blocks negative stock)
      await applyStockMovements(
        tx,
        lineItems.map((l) => ({
          productId: l.productId,
          warehouseId: parsed.warehouseId,
          type: "POS_SALE_OUT",
          quantityDelta: -l.qty,
          unitCost: l.weightedAvgCost,
          referenceDocType: "POS_SALE",
          referenceDocId: createdSale.id,
          referenceCode: createdSale.saleNumber,
          reason: `POS sale to ${parsed.customerName} (${parsed.paymentMethod})`,
          performedById: actor.id,
        })),
      );

      await tx.auditLog.create({
        data: {
          storeId: warehouse.storeId,
          entityType: "PosSale",
          entityId: createdSale.id,
          action: "POS_SALE_COMPLETED",
          actorId: actor.id,
          ipAddress,
          reason: `POS Sale ${createdSale.saleNumber} / ${createdSale.invoiceNumber} for ${parsed.customerName} (${lineItems.length} item(s))`,
          afterJson: {
            saleNumber: createdSale.saleNumber,
            invoiceNumber: createdSale.invoiceNumber,
            taxRate,
            subtotalAmount,
            taxAmount,
            totalAmount,
            paymentMethod: parsed.paymentMethod,
          },
        },
      });

      return createdSale;
    });

    await notifyUsersByIds([actor.id], {
      category: "POS",
      title: "POS Sale Completed",
      message: `${sale.saleNumber} (${sale.invoiceNumber}) completed for ${parsed.customerName}.`,
      href: "/pos",
      entityType: "PosSale",
      entityId: sale.id,
      eventKey: `pos-sale:${sale.id}`,
    });

    await checkAndNotifyLowStock(parsed.items.map((l) => l.productId));

    return NextResponse.json({ sale }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
