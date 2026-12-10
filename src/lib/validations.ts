import { AdjustmentType, ProductStatus, ProductUnit, Role, SupplierStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(100),
  role: z.nativeEnum(Role),
  isActive: z.boolean().optional().default(true),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  role: z.nativeEnum(Role).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).max(100).optional(),
  revokeSessions: z.boolean().optional(),
});

export const updateSystemSettingsSchema = z.object({
  currencyCode: z.string().trim().min(3).max(5).toUpperCase(),
  currencySymbol: z.string().trim().min(1).max(4),
  adjustmentQtyThreshold: z.coerce.number().int().min(1).max(100000),
  adjustmentValueThreshold: z.coerce.number().positive().max(100000000),
  issueQtyThreshold: z.coerce.number().int().min(1).max(100000).optional(),
  issueValueThreshold: z.coerce.number().positive().max(100000000).optional(),
});

export function jsonError(message: string, status = 400, details?: unknown): NextResponse {
  return NextResponse.json(
    details !== undefined ? { error: message, details } : { error: message },
    { status },
  );
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof z.ZodError) {
    return jsonError("Validation failed.", 400, error.flatten().fieldErrors);
  }
  if (error instanceof Error && error.name === "AuthError") {
    return jsonError(error.message, 401);
  }
  if (error instanceof Error && error.name === "ForbiddenError") {
    return jsonError(error.message, 403);
  }
  if (error instanceof Error && error.name === "SelfApprovalError") {
    return jsonError(error.message, 403);
  }
  if (
    error instanceof Error &&
    (error.name === "InsufficientStockError" ||
      error.name === "DuplicateIdempotencyError" ||
      error.name === "DomainConflictError")
  ) {
    return jsonError(error.message, 409);
  }
  if (error instanceof Error && error.name === "InactiveEntityError") {
    return jsonError(error.message, 400);
  }

  console.error("[API_ERROR]", error);
  return jsonError("An unexpected server error occurred.", 500);
}

export const createProductSchema = z
  .object({
    sku: z.string().trim().min(2, "SKU must be at least 2 characters.").max(40).toUpperCase(),
    barcode: z.string().trim().min(3).max(64).optional().or(z.literal("")),
    name: z.string().trim().min(2, "Product name is required.").max(140),
    description: z.string().trim().max(500).optional().or(z.literal("")),
    categoryId: z.string().uuid("Select a valid category."),
    preferredSupplierId: z.string().uuid().optional().or(z.literal("")),
    unit: z.nativeEnum(ProductUnit).default("PCS"),
    costPrice: z.coerce.number().nonnegative().max(10000000),
    sellingPrice: z.coerce.number().nonnegative().max(10000000),
    minStockLevel: z.coerce.number().int().min(0).max(1000000).default(10),
    reorderQty: z.coerce.number().int().min(0).max(1000000).default(50),
    openingWarehouseId: z.string().uuid().optional().or(z.literal("")),
    openingQty: z.coerce.number().int().min(0).max(1000000).optional().default(0),
  })
  .refine(
    (data) => !(data.openingQty > 0 && !data.openingWarehouseId),
    {
      message: "Select an opening warehouse when providing an opening stock quantity.",
      path: ["openingWarehouseId"],
    },
  );

export const updateProductSchema = z.object({
  sku: z.string().trim().min(2).max(40).toUpperCase().optional(),
  barcode: z.string().trim().min(3).max(64).nullable().optional().or(z.literal("")),
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  categoryId: z.string().uuid().optional(),
  preferredSupplierId: z.string().uuid().nullable().optional().or(z.literal("")),
  unit: z.nativeEnum(ProductUnit).optional(),
  costPrice: z.coerce.number().nonnegative().max(10000000).optional(),
  sellingPrice: z.coerce.number().nonnegative().max(10000000).optional(),
  minStockLevel: z.coerce.number().int().min(0).max(1000000).optional(),
  reorderQty: z.coerce.number().int().min(0).max(1000000).optional(),
  status: z.nativeEnum(ProductStatus).optional(),
});

export const createSupplierSchema = z.object({
  code: z.string().trim().min(2).max(32).toUpperCase(),
  name: z.string().trim().min(2).max(140),
  contactPerson: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().min(6).max(30),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  leadTimeDays: z.coerce.number().int().min(1).max(365).default(7),
});

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  contactPerson: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  phone: z.string().trim().min(6).max(30).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  leadTimeDays: z.coerce.number().int().min(1).max(365).optional(),
  status: z.nativeEnum(SupplierStatus).optional(),
});

export const createMaterialIssueSchema = z.object({
  warehouseId: z.string().uuid("Select a valid warehouse."),
  recipientDepartment: z.string().trim().min(2, "Department is required.").max(100),
  recipientName: z.string().trim().max(100).optional().or(z.literal("")),
  idempotencyKey: z.string().trim().min(8).max(120),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        issuedQty: z.coerce.number().int().min(1).max(1000000),
        batchNumber: z.string().trim().max(64).optional().or(z.literal("")),
        expiryDate: z.string().datetime().optional().or(z.literal("")),
      }),
    )
    .min(1, "Select at least one item to issue."),
});

export const resolveDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  rejectionReason: z.string().trim().max(300).optional(),
});

export const createMaterialReturnSchema = z.object({
  issueId: z.string().uuid("Select a valid completed material issue."),
  idempotencyKey: z.string().trim().min(8).max(120),
  reason: z.string().trim().min(3, "Return reason is required.").max(300),
  items: z
    .array(
      z.object({
        issueItemId: z.string().uuid(),
        returnQty: z.coerce.number().int().min(1).max(1000000),
        batchNumber: z.string().trim().max(64).optional().or(z.literal("")),
        expiryDate: z.string().datetime().optional().or(z.literal("")),
      }),
    )
    .min(1, "Provide at least one item to return."),
});

export const createAdjustmentSchema = z.object({
  warehouseId: z.string().uuid("Select a valid warehouse."),
  productId: z.string().uuid("Select a valid product."),
  type: z.nativeEnum(AdjustmentType),
  quantity: z.coerce.number().int().min(1).max(1000000),
  idempotencyKey: z.string().trim().min(8).max(120),
  reason: z.string().trim().min(3, "Reason is required.").max(300),
});
