import type { ProductStatus, ProductUnit, SupplierStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ForbiddenError } from "@/lib/rbac";
import {
  applyStockMovements,
  DomainConflictError,
  InactiveEntityError,
  runStockTransaction,
} from "@/server/stock-engine";

export const FORBIDDEN_PRODUCT_EDIT_KEYS = [
  "quantity",
  "quantityOnHand",
  "stock",
  "openingQty",
  "openingWarehouseId",
  "weightedAvgCost",
] as const;

export interface CreateProductInput {
  sku: string;
  barcode?: string | null;
  name: string;
  description?: string | null;
  categoryId: string;
  preferredSupplierId?: string | null;
  unit: ProductUnit;
  costPrice: number;
  sellingPrice: number;
  minStockLevel: number;
  reorderQty: number;
  openingWarehouseId?: string | null;
  openingQty: number;
}

export async function createProductOp(
  actor: { id: string; storeId?: string | null },
  input: CreateProductInput,
) {
  const storeId = actor.storeId ?? null;
  const normalizedBarcode = input.barcode?.trim() ? input.barcode.trim() : null;
  const normalizedSupplierId = input.preferredSupplierId?.trim()
    ? input.preferredSupplierId.trim()
    : null;
  const normalizedOpeningWhId = input.openingWarehouseId?.trim()
    ? input.openingWarehouseId.trim()
    : null;

  const [existingSku, existingBarcode, category, supplier, warehouse] = await Promise.all([
    prisma.product.findFirst({
      where: { sku: input.sku, ...(storeId ? { storeId } : {}) },
      select: { id: true },
    }),
    normalizedBarcode
      ? prisma.product.findFirst({
          where: { barcode: normalizedBarcode, ...(storeId ? { storeId } : {}) },
          select: { id: true },
        })
      : Promise.resolve(null),
    prisma.category.findUnique({ where: { id: input.categoryId }, select: { id: true, storeId: true } }),
    normalizedSupplierId
      ? prisma.supplier.findUnique({
          where: { id: normalizedSupplierId },
          select: { id: true, name: true, status: true, storeId: true },
        })
      : Promise.resolve(null),
    input.openingQty > 0 && normalizedOpeningWhId
      ? prisma.warehouse.findUnique({
          where: { id: normalizedOpeningWhId },
          select: { id: true, code: true, isActive: true, storeId: true },
        })
      : Promise.resolve(null),
  ]);

  if (existingSku) {
    throw new DomainConflictError(`A product with SKU "${input.sku}" already exists.`);
  }
  if (existingBarcode) {
    throw new DomainConflictError(
      `A product with barcode "${normalizedBarcode}" already exists.`,
    );
  }
  if (!category) {
    throw new DomainConflictError("Selected category does not exist.");
  }
  const expectedStoreId = storeId ?? category.storeId;
  if (category.storeId !== expectedStoreId) {
    throw new ForbiddenError("Cross-store category assignment is not allowed.");
  }
  if (normalizedSupplierId) {
    if (!supplier) {
      throw new DomainConflictError("Selected supplier does not exist.");
    }
    if (supplier.storeId && supplier.storeId !== expectedStoreId) {
      throw new ForbiddenError("Cross-store supplier assignment is not allowed.");
    }
    if (supplier.status !== "ACTIVE") {
      throw new InactiveEntityError(
        `Cannot assign inactive supplier "${supplier.name}" to a product.`,
      );
    }
  }
  if (input.openingQty > 0) {
    if (!warehouse || !warehouse.isActive) {
      throw new InactiveEntityError(
        "Opening stock warehouse is invalid or inactive.",
      );
    }
    if (warehouse.storeId !== expectedStoreId) {
      throw new ForbiddenError("Cross-store opening warehouse assignment is not allowed.");
    }
  }

  return runStockTransaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        storeId: storeId ?? category.storeId,
        sku: input.sku,
        barcode: normalizedBarcode,
        name: input.name,
        description: input.description?.trim() ? input.description.trim() : null,
        categoryId: input.categoryId,
        preferredSupplierId: normalizedSupplierId,
        unit: input.unit,
        costPrice: input.costPrice,
        weightedAvgCost: input.costPrice,
        sellingPrice: input.sellingPrice,
        minStockLevel: input.minStockLevel,
        reorderQty: input.reorderQty,
        status: "ACTIVE",
        createdById: actor.id,
      },
      include: {
        category: { select: { id: true, code: true, name: true } },
        preferredSupplier: { select: { id: true, code: true, name: true, status: true } },
      },
    });

    if (input.openingQty > 0 && normalizedOpeningWhId) {
      await applyStockMovements(tx, [
        {
          productId: product.id,
          warehouseId: normalizedOpeningWhId,
          type: "OPENING_STOCK",
          quantityDelta: input.openingQty,
          unitCost: input.costPrice,
          referenceDocType: "PRODUCT_INIT",
          referenceDocId: product.id,
          referenceCode: `INIT-${product.sku}`,
          reason: "Initial opening stock at product creation",
          performedById: actor.id,
        },
      ]);
    }

    await tx.auditLog.create({
      data: {
        entityType: "Product",
        entityId: product.id,
        action: "PRODUCT_CREATE",
        actorId: actor.id,
        reason:
          input.openingQty > 0
            ? `Created product ${product.sku} with opening stock ${input.openingQty}`
            : `Created product ${product.sku} with zero opening stock`,
        afterJson: {
          sku: product.sku,
          name: product.name,
          costPrice: input.costPrice,
          openingQty: input.openingQty,
        },
      },
    });

    return product;
  });
}

export interface UpdateProductInput {
  sku?: string;
  barcode?: string | null;
  name?: string;
  description?: string | null;
  categoryId?: string;
  preferredSupplierId?: string | null;
  unit?: ProductUnit;
  costPrice?: number;
  sellingPrice?: number;
  minStockLevel?: number;
  reorderQty?: number;
  status?: ProductStatus;
}

export async function updateProductOp(
  actor: { id: string; storeId?: string | null },
  productId: string,
  input: UpdateProductInput,
) {
  const existing = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      storeId: true,
      sku: true,
      barcode: true,
      name: true,
      status: true,
      preferredSupplierId: true,
    },
  });
  if (!existing) {
    throw new DomainConflictError("Product not found.");
  }
  if (actor.storeId && existing.storeId !== actor.storeId) {
    throw new DomainConflictError("Product not found in your store.");
  }

  if (input.sku && input.sku !== existing.sku) {
    const dupSku = await prisma.product.findFirst({
      where: {
        sku: input.sku,
        ...(existing.storeId ? { storeId: existing.storeId } : {}),
      },
      select: { id: true },
    });
    if (dupSku) {
      throw new DomainConflictError(`SKU "${input.sku}" is already used by another product.`);
    }
  }

  const nextBarcode =
    input.barcode === undefined
      ? undefined
      : input.barcode?.trim()
        ? input.barcode.trim()
        : null;

  if (nextBarcode && nextBarcode !== existing.barcode) {
    const dupBc = await prisma.product.findFirst({
      where: {
        barcode: nextBarcode,
        storeId: existing.storeId,
      },
      select: { id: true },
    });
    if (dupBc) {
      throw new DomainConflictError(
        `Barcode "${nextBarcode}" is already used by another product.`,
      );
    }
  }

  const nextSupplierId =
    input.preferredSupplierId === undefined
      ? undefined
      : input.preferredSupplierId?.trim()
        ? input.preferredSupplierId.trim()
        : null;

  if (nextSupplierId) {
    const sup = await prisma.supplier.findUnique({
      where: { id: nextSupplierId },
      select: { id: true, name: true, status: true },
    });
    if (!sup) {
      throw new DomainConflictError("Selected supplier does not exist.");
    }
    if (sup.status !== "ACTIVE" && nextSupplierId !== existing.preferredSupplierId) {
      throw new InactiveEntityError(
        `Cannot assign inactive supplier "${sup.name}" as preferred supplier.`,
      );
    }
  }

  return runStockTransaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: {
        ...(input.sku !== undefined ? { sku: input.sku } : {}),
        ...(nextBarcode !== undefined ? { barcode: nextBarcode } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(nextSupplierId !== undefined ? { preferredSupplierId: nextSupplierId } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
        ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice } : {}),
        ...(input.minStockLevel !== undefined ? { minStockLevel: input.minStockLevel } : {}),
        ...(input.reorderQty !== undefined ? { reorderQty: input.reorderQty } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      include: {
        category: { select: { id: true, code: true, name: true } },
        preferredSupplier: { select: { id: true, code: true, name: true, status: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "Product",
        entityId: updated.id,
        action:
          input.status && input.status !== existing.status
            ? `PRODUCT_STATUS_${input.status}`
            : "PRODUCT_UPDATE",
        actorId: actor.id,
        reason: `Updated master details for ${updated.sku}`,
        beforeJson: {
          sku: existing.sku,
          name: existing.name,
          status: existing.status,
        },
        afterJson: {
          sku: updated.sku,
          name: updated.name,
          status: updated.status,
        },
      },
    });

    return updated;
  });
}

export async function createSupplierOp(
  actor: { id: string; storeId?: string | null },
  input: {
    code: string;
    name: string;
    contactPerson: string;
    email: string;
    phone: string;
    address?: string | null;
    leadTimeDays: number;
  },
) {
  const storeId = actor.storeId ?? null;
  const existing = await prisma.supplier.findFirst({
    where: { code: input.code, ...(storeId ? { storeId } : {}) },
    select: { id: true },
  });
  if (existing) {
    throw new DomainConflictError(`Supplier code "${input.code}" already exists.`);
  }

  return runStockTransaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        ...(storeId ? { storeId } : {}),
        code: input.code,
        name: input.name,
        contactPerson: input.contactPerson,
        email: input.email,
        phone: input.phone,
        address: input.address?.trim() ? input.address.trim() : null,
        leadTimeDays: input.leadTimeDays,
        status: "ACTIVE",
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "Supplier",
        entityId: supplier.id,
        action: "SUPPLIER_CREATE",
        actorId: actor.id,
        reason: `Registered supplier ${supplier.code} (${supplier.name})`,
      },
    });

    return supplier;
  });
}

export async function updateSupplierOp(
  actor: { id: string; storeId?: string | null },
  supplierId: string,
  input: {
    name?: string;
    contactPerson?: string;
    email?: string;
    phone?: string;
    address?: string | null;
    leadTimeDays?: number;
    status?: SupplierStatus;
  },
) {
  const existing = await prisma.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, storeId: true, code: true, name: true, status: true },
  });
  if (!existing) {
    throw new DomainConflictError("Supplier not found.");
  }
  if (actor.storeId && existing.storeId !== actor.storeId) {
    throw new DomainConflictError("Supplier not found in your store.");
  }

  return runStockTransaction(async (tx) => {
    const updated = await tx.supplier.update({
      where: { id: supplierId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "Supplier",
        entityId: updated.id,
        action:
          input.status && input.status !== existing.status
            ? `SUPPLIER_STATUS_${input.status}`
            : "SUPPLIER_UPDATE",
        actorId: actor.id,
        reason: `Updated supplier ${updated.code}`,
        beforeJson: { name: existing.name, status: existing.status },
        afterJson: { name: updated.name, status: updated.status },
      },
    });

    return updated;
  });
}
