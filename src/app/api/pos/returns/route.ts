import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { assertRecordStore, requireAuth } from "@/lib/auth";
import { checkDistributedRateLimit, getClientIp } from "@/lib/rate-limit";
import { PERMISSIONS } from "@/lib/rbac";
import {
  createPosReturnSchema,
  handleApiError,
  jsonError,
  ValidationError,
} from "@/lib/validations";
import { notifyRoles, notifyUsersByIds } from "@/server/notifications";
import {
  applyStockMovements,
  DomainConflictError,
  DuplicateIdempotencyError,
  generateDocumentNumber,
  runStockTransaction,
} from "@/server/stock-engine";

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.POS_SELL, {
      resource: "POST /api/pos/returns",
    });

    const ipAddress = getClientIp(request.headers);
    const limit = await checkDistributedRateLimit(`pos-return:${actor.id}`, 25, 60 * 1000);
    if (!limit.allowed) {
      return jsonError("Too many POS return requests. Please wait shortly.", 429);
    }

    const body = await request.json();
    const parsed = createPosReturnSchema.parse(body);
    const idempotencyKey = parsed.idempotencyKey ?? `PRET-${randomUUID()}`;

    const uniqueItemIds = Array.from(new Set(parsed.items.map((i) => i.posSaleItemId)));
    if (uniqueItemIds.length !== parsed.items.length) {
      throw new ValidationError("Duplicate invoice line items in return request.");
    }

    const posReturn = await runStockTransaction(async (tx) => {
      const existing = await tx.posReturn.findUnique({
        where: { idempotencyKey },
        select: { id: true, returnNumber: true },
      });
      if (existing) {
        throw new DuplicateIdempotencyError(
          `Duplicate POS return prevented (${existing.returnNumber}).`,
          existing.id,
          existing.returnNumber,
        );
      }

      const sale = await tx.posSale.findUnique({
        where: { id: parsed.posSaleId },
        include: {
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, weightedAvgCost: true } },
            },
          },
        },
      });
      if (!sale) {
        throw new ValidationError("Original POS sale invoice not found.");
      }
      assertRecordStore(actor, sale.storeId, "POS sale");

      const saleItemMap = new Map(sale.items.map((it) => [it.id, it]));
      const taxMultiplier = 1 + Number(sale.taxRate) / 100;

      let refundAmount = 0;
      const resolvedLines: Array<{
        saleItemId: string;
        previousReturnedQty: number;
        productId: string;
        sku: string;
        returnQty: number;
        refundLineTotal: number;
        weightedAvgCost: number;
      }> = [];

      for (const reqItem of parsed.items) {
        const saleItem = saleItemMap.get(reqItem.posSaleItemId);
        if (!saleItem) {
          throw new ValidationError("Return references an item not belonging to this POS invoice.");
        }
        const remaining = saleItem.qty - saleItem.returnedQty;
        if (reqItem.returnQty > remaining) {
          throw new DomainConflictError(
            `Cannot return ${reqItem.returnQty} of ${saleItem.product.sku}: only ${remaining} unit(s) remain returnable.`,
          );
        }

        const refundLineTotal = Number(
          (Number(saleItem.unitPrice) * taxMultiplier * reqItem.returnQty).toFixed(2),
        );
        refundAmount += refundLineTotal;
        resolvedLines.push({
          saleItemId: saleItem.id,
          previousReturnedQty: saleItem.returnedQty,
          productId: saleItem.productId,
          sku: saleItem.product.sku,
          returnQty: reqItem.returnQty,
          refundLineTotal,
          weightedAvgCost: Number(saleItem.product.weightedAvgCost),
        });
      }

      refundAmount = Number(refundAmount.toFixed(2));
      const returnNumber = generateDocumentNumber("PRET");

      // Optimistic atomic guard prevents concurrent over-returns on the same invoice line
      for (const line of resolvedLines) {
        const guard = await tx.posSaleItem.updateMany({
          where: {
            id: line.saleItemId,
            returnedQty: line.previousReturnedQty,
          },
          data: {
            returnedQty: { increment: line.returnQty },
          },
        });
        if (guard.count !== 1) {
          throw new DomainConflictError(
            `Concurrent return detected for ${line.sku}. Refresh invoice and retry.`,
          );
        }
      }

      const createdReturn = await tx.posReturn.create({
        data: {
          storeId: sale.storeId,
          returnNumber,
          posSaleId: sale.id,
          warehouseId: sale.warehouseId,
          reason: parsed.reason,
          refundAmount,
          processedById: actor.id,
          idempotencyKey,
          items: {
            create: resolvedLines.map((l) => ({
              posSaleItemId: l.saleItemId,
              productId: l.productId,
              returnQty: l.returnQty,
              refundLineTotal: l.refundLineTotal,
            })),
          },
        },
        include: {
          items: true,
        },
      });

      await applyStockMovements(
        tx,
        resolvedLines.map((l) => ({
          productId: l.productId,
          warehouseId: sale.warehouseId,
          type: "RETURN_IN",
          quantityDelta: l.returnQty,
          unitCost: l.weightedAvgCost,
          referenceDocType: "POS_RETURN",
          referenceDocId: createdReturn.id,
          referenceCode: createdReturn.returnNumber,
          reason: `POS Return ${createdReturn.returnNumber} for ${sale.invoiceNumber}: ${parsed.reason}`,
          performedById: actor.id,
        })),
      );

      await tx.auditLog.create({
        data: {
          storeId: sale.storeId,
          entityType: "PosReturn",
          entityId: createdReturn.id,
          action: "POS_RETURN_COMPLETED",
          actorId: actor.id,
          ipAddress,
          reason: `Processed POS Return ${createdReturn.returnNumber} against ${sale.invoiceNumber} (${resolvedLines.length} line(s), refund ${refundAmount.toFixed(2)})`,
          afterJson: {
            returnNumber: createdReturn.returnNumber,
            invoiceNumber: sale.invoiceNumber,
            refundAmount,
            items: resolvedLines.map((l) => ({ sku: l.sku, returnQty: l.returnQty })),
          },
        },
      });

      return createdReturn;
    });

    await notifyUsersByIds([actor.id], {
      category: "POS",
      title: "POS Return Processed",
      message: `${posReturn.returnNumber} processed (refund ${posReturn.refundAmount.toFixed(2)}).`,
      href: "/pos",
      entityType: "PosReturn",
      entityId: posReturn.id,
      eventKey: `pos-return:${posReturn.id}`,
    });

    await notifyRoles(["INVENTORY_MANAGER"], {
      category: "POS",
      title: "POS Return Restocked",
      message: `${posReturn.returnNumber} returned items to stock.`,
      href: "/inventory",
      entityType: "PosReturn",
      entityId: posReturn.id,
      eventKey: `pos-return-inv:${posReturn.id}`,
      excludeUserId: actor.id,
    });

    return NextResponse.json({ posReturn }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
