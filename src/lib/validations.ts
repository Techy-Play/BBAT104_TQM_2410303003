import { AdjustmentType, PaymentMethod, ProductStatus, ProductUnit, Role, SupplierStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { VALID_PERMISSION_SET } from "@/lib/rbac";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, "Enter your email address or username.")
    .max(120)
    .toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined));

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,40}$/, "Username must be 3–40 characters (letters, numbers, ., _, -).")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  department: optionalTrimmedText(80),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(100),
  role: z.nativeEnum(Role).optional().default("STOREKEEPER"),
  customRoleId: z.string().uuid().optional().nullable(),
  supplierId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().optional().default(true),
  mustChangePassword: z.boolean().optional().default(false),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,40}$/, "Username must be 3–40 characters.")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  department: z.string().trim().max(80).optional().nullable(),
  role: z.nativeEnum(Role).optional(),
  customRoleId: z.string().uuid().optional().nullable(),
  supplierId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().optional(),
  mustChangePassword: z.boolean().optional(),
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

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

const TRANSIENT_DB_ERROR_CODES = new Set([
  "P1001",
  "P1008",
  "P1017",
  "P2024",
  "P2028",
  "P2034",
]);

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof z.ZodError) {
    return jsonError("Validation failed.", 400, error.flatten().fieldErrors);
  }
  if (error instanceof Error && error.name === "ValidationError") {
    return jsonError(error.message, 400);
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

  const errCode =
    error instanceof Error && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  if (TRANSIENT_DB_ERROR_CODES.has(errCode)) {
    console.error("[API_TRANSIENT_DB_ERROR]", error);
    return jsonError(
      "Database transaction timed out or connection pool was busy. No stock was modified; please retry.",
      503,
    );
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

export const resolveDecisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    rejectionReason: z.string().trim().max(300).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "REJECT") {
      const reason = data.rejectionReason?.trim() ?? "";
      if (reason.length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rejectionReason"],
          message: "Provide a meaningful rejection reason (at least 5 characters).",
        });
      }
    }
  });

export const resolveMaterialIssueSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    rejectionReason: z.string().trim().max(300).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "REJECT") {
      const reason = data.rejectionReason?.trim() ?? "";
      if (reason.length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rejectionReason"],
          message: "Provide a meaningful rejection reason (at least 5 characters).",
        });
      }
    }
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

export const createPurchaseRequestSchema = z.object({
  warehouseId: z.string().uuid("Select a valid target warehouse."),
  idempotencyKey: z.string().trim().min(8).max(120),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        requestedQty: z.coerce.number().int().min(1).max(1000000),
      }),
    )
    .min(1, "Add at least one item to the purchase request."),
});

export const createPurchaseOrderSchema = z.object({
  prId: z.string().uuid().optional().or(z.literal("")),
  supplierId: z.string().uuid("Select an active supplier."),
  warehouseId: z.string().uuid("Select a destination warehouse."),
  idempotencyKey: z.string().trim().min(8).max(120),
  expectedDeliveryDate: z.string().optional().or(z.literal("")),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        orderedQty: z.coerce.number().int().min(1).max(1000000),
        unitCost: z.coerce.number().nonnegative().max(10000000),
      }),
    )
    .min(1, "Add at least one item to the purchase order."),
});

export const createGrnSchema = z.object({
  poId: z.string().uuid("Select an approved purchase order."),
  idempotencyKey: z.string().trim().min(8).max(120),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
  items: z
    .array(
      z
        .object({
          poItemId: z.string().uuid(),
          receivedQty: z.coerce.number().int().min(0).max(1000000),
          acceptedQty: z.coerce.number().int().min(0).max(1000000),
          damagedQty: z.coerce.number().int().min(0).max(1000000).default(0),
          rejectedQty: z.coerce.number().int().min(0).max(1000000).default(0),
          excessQty: z.coerce.number().int().min(0).max(1000000).default(0),
          discrepancyNotes: z.string().trim().max(300).optional().or(z.literal("")),
          batchNumber: z.string().trim().max(64).optional().or(z.literal("")),
          expiryDate: z.string().optional().or(z.literal("")),
        })
        .refine(
          (line) =>
            line.acceptedQty + line.damagedQty + line.rejectedQty + line.excessQty ===
            line.receivedQty,
          {
            message:
              "Received quantity must equal accepted + damaged + rejected + excess quantities.",
          },
        ),
    )
    .min(1, "Provide at least one received line item.")
    .refine(
      (items) => items.some((it) => it.receivedQty > 0),
      "At least one item must have received quantity > 0.",
    ),
});

export const verifyGrnDiscrepancySchema = z.object({
  notes: z.string().trim().max(400).optional().or(z.literal("")),
  resolutions: z
    .array(
      z.object({
        grnItemId: z.string().uuid(),
        excessDecision: z
          .enum(["APPROVED_INTO_STOCK", "RETURNED_TO_SUPPLIER"])
          .optional(),
        defectDecision: z
          .enum(["RETURNED_TO_SUPPLIER", "WRITTEN_OFF"])
          .optional(),
        discrepancyNotes: z.string().trim().max(300).optional().or(z.literal("")),
        logDefect: z.boolean().optional().default(true),
      }),
    )
    .min(1, "Provide resolution for at least one discrepancy item."),
});

export const createStockTransferSchema = z
  .object({
    sourceWarehouseId: z.string().uuid("Select source warehouse."),
    destinationWarehouseId: z.string().uuid("Select destination warehouse."),
    idempotencyKey: z.string().trim().min(8).max(120),
    notes: z.string().trim().max(400).optional().or(z.literal("")),
    items: z
      .array(
        z.object({
          productId: z.string().uuid(),
          requestedQty: z.coerce.number().int().min(1).max(1000000),
        }),
      )
      .min(1, "Add at least one item to transfer."),
  })
  .refine((d) => d.sourceWarehouseId !== d.destinationWarehouseId, {
    message: "Source and destination warehouses must be different.",
    path: ["destinationWarehouseId"],
  });

export const dispatchTransferSchema = z.object({
  dispatchIdempotencyKey: z.string().trim().min(8).max(120),
});

export const receiveTransferSchema = z.object({
  receiveIdempotencyKey: z.string().trim().min(8).max(120),
  items: z
    .array(
      z.object({
        transferItemId: z.string().uuid(),
        receivedQty: z.coerce.number().int().min(0).max(1000000),
        discrepancyReason: z.string().trim().max(300).optional().or(z.literal("")),
      }),
    )
    .min(1),
});

export const createSearchPresetSchema = z.object({
  name: z.string().trim().min(2, "Preset name is required.").max(60),
  filtersJson: z.record(z.string(), z.string()),
  sortBy: z.enum([
    "name",
    "quantity",
    "costPrice",
    "sellingPrice",
    "createdAt",
    "updatedAt",
  ]),
  sortOrder: z.enum(["asc", "desc"]),
});

export const seedBenchmarkSchema = z.object({
  datasetSize: z.union([z.literal(1000), z.literal(10000), z.literal(25000)]),
});

export const runBenchmarkSchema = z.object({
  datasetSize: z.union([z.literal(1000), z.literal(10000), z.literal(25000)]),
  searchMethod: z.enum(["INDEXED_BTREE_GIN", "UNINDEXED_SEQ_SCAN"]),
  filterProfile: z.enum(["NAME_SUBSTRING", "SKU_EXACT", "CATEGORY_AND_PRICE"]),
  queryText: z.string().trim().max(80).default("Proximity Sensor"),
  iterations: z.coerce.number().int().min(1).max(15).default(5),
  isWarmRun: z.boolean().default(true),
});

export const benchmarkClientTimingSchema = z.object({
  clientMs: z.coerce.number().nonnegative().max(120000),
});

export const REPORT_TYPES = [
  "stock",
  "valuation",
  "movements",
  "low_stock",
  "purchases",
  "sales",
  "user_activity",
] as const;

export const REPORT_FORMATS = ["json", "csv", "xlsx", "pdf"] as const;

export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES).default("stock"),
  format: z.enum(REPORT_FORMATS).default("json"),
  fullExport: z.enum(["0", "1"]).optional().default("0"),
  warehouseId: z.string().uuid().optional().or(z.literal("")),
  categoryId: z.string().uuid().optional().or(z.literal("")),
  supplierId: z.string().uuid().optional().or(z.literal("")),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  q: z.string().trim().max(80).optional().or(z.literal("")),
});

export const updateFmeaSchema = z.object({
  severity: z.coerce.number().int().min(1, "Severity must be 1–10.").max(10),
  occurrence: z.coerce.number().int().min(1, "Occurrence must be 1–10.").max(10),
  detection: z.coerce.number().int().min(1, "Detection must be 1–10.").max(10),
  pokaYokeControl: z.string().trim().min(5).max(400),
  mitigationAction: z.string().trim().min(5).max(400),
  ownerRole: z.enum(["ADMIN", "INVENTORY_MANAGER", "PURCHASE_MANAGER", "STOREKEEPER"]),
});

export const createDefectSchema = z.object({
  module: z.string().trim().min(2, "Module is required.").max(60),
  title: z.string().trim().min(4, "Defect title is required.").max(140),
  description: z.string().trim().min(6, "Description is required.").max(600),
  rootCauseCategory: z.enum(["PEOPLE", "PROCESS", "SOFTWARE_CODE", "INFRASTRUCTURE"]),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  fmeaItemId: z.string().uuid().optional().or(z.literal("")),
});

export const updateDefectStatusSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]),
});

export const createPdcaSchema = z.object({
  cycleName: z.string().trim().min(4, "Cycle name is required.").max(140),
  planText: z.string().trim().min(5, "Plan step is required.").max(500),
  doText: z.string().trim().max(500).optional().default(""),
  checkText: z.string().trim().max(500).optional().default(""),
  actText: z.string().trim().max(500).optional().default(""),
  baselineMetric: z.string().trim().min(2, "Baseline metric is required.").max(140),
  targetMetric: z.string().trim().min(2, "Target metric is required.").max(140),
  measuredMetric: z.string().trim().max(140).optional().default("Pending measurement"),
  defectLogId: z.string().uuid().optional().or(z.literal("")),
});

export const updatePdcaSchema = z.object({
  status: z.enum(["PLAN", "DO", "CHECK", "ACT", "COMPLETED"]).optional(),
  doText: z.string().trim().max(500).optional(),
  checkText: z.string().trim().max(500).optional(),
  actText: z.string().trim().max(500).optional(),
  measuredMetric: z.string().trim().max(140).optional(),
});

const validPermissionListSchema = z
  .array(
    z.string().refine((val) => VALID_PERMISSION_SET.has(val), {
      message: "Invalid permission identifier.",
    }),
  )
  .max(100);

export const createCustomRoleSchema = z.object({
  name: z.string().trim().min(2, "Role name must be at least 2 characters.").max(60),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{1,39}$/, "Role code must be uppercase letters/numbers/underscores.")
    .optional(),
  description: z.string().trim().max(240).optional().default(""),
  defaultRoute: z
    .string()
    .trim()
    .regex(/^\/[a-z0-9\-/]*$/i, "Default route must start with '/'.")
    .optional()
    .default("/"),
  permissions: validPermissionListSchema,
});

export const updateCustomRoleSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(240).optional(),
  defaultRoute: z
    .string()
    .trim()
    .regex(/^\/[a-z0-9\-/]*$/i)
    .optional(),
  isActive: z.boolean().optional(),
  permissions: validPermissionListSchema.optional(),
});

export const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(6, "Current password is required."),
  newPassword: z.string().min(8, "New password must be at least 8 characters.").max(100),
});

export const createPosSaleSchema = z.object({
  warehouseId: z.string().uuid("Select a billing warehouse."),
  customerName: z.string().trim().min(2, "Customer name is required.").max(120),
  customerContact: z.string().trim().max(80).optional().default(""),
  paymentMethod: z.nativeEnum(PaymentMethod).default("CASH"),
  taxRate: z.coerce.number().min(0, "Tax rate cannot be negative.").max(28, "Tax rate cannot exceed 28%.").optional().default(0),
  notes: z.string().trim().max(240).optional().default(""),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qty: z.coerce.number().int().positive("Quantity must be at least 1."),
      }),
    )
    .min(1, "Add at least one item to bill."),
});

export const createPosReturnSchema = z.object({
  posSaleId: z.string().uuid("Select a valid POS sale."),
  reason: z.string().trim().min(5, "Provide a meaningful return reason (at least 5 characters).").max(240),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  items: z
    .array(
      z.object({
        posSaleItemId: z.string().uuid(),
        returnQty: z.coerce.number().int().positive("Return quantity must be at least 1."),
      }),
    )
    .min(1, "Select at least one item to return."),
});

export const createCustomerOrderSchema = z.object({
  warehouseId: z.string().uuid("Select a fulfillment warehouse."),
  notes: z.string().trim().max(240).optional().default(""),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qty: z.coerce.number().int().positive("Quantity must be at least 1."),
      }),
    )
    .min(1, "Select at least one product to order."),
});

export const resolveCustomerOrderSchema = z
  .object({
    decision: z.enum(["APPROVE_FULFILL", "REJECT", "MARK_PAID", "WAIVE_PAYMENT"]),
    rejectionReason: z.string().trim().max(240).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "REJECT") {
      const reason = data.rejectionReason?.trim() ?? "";
      if (reason.length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rejectionReason"],
          message: "Provide a rejection reason of at least 5 characters.",
        });
      }
    }
  });

export const createSupplierDispatchSchema = z.object({
  poId: z.string().uuid("Select a Purchase Order."),
  carrier: z.string().trim().min(2, "Carrier name is required.").max(80),
  trackingRef: z.string().trim().min(2, "Tracking or challan reference is required.").max(80),
  dispatchQtyInfo: z.string().trim().min(3, "Specify dispatched item quantities.").max(300),
  notes: z.string().trim().max(240).optional().default(""),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});

export const createStoreSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Store code is required.")
    .max(24)
    .regex(/^[A-Z0-9-]+$/, "Store code must use uppercase letters, numbers, and hyphens."),
  name: z.string().trim().min(2, "Store name is required.").max(100),
  location: z.string().trim().max(160).optional().default(""),
  adminName: z.string().trim().min(2, "Store Admin name is required.").max(80),
  adminEmail: z.string().trim().email("Valid Store Admin email is required.").toLowerCase(),
  adminUsername: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32)
    .regex(/^[a-z0-9_.-]+$/i, "Username may only contain letters, digits, _, ., and -.")
    .toLowerCase(),
  adminPassword: z
    .string()
    .min(8, "Initial password must be at least 8 characters.")
    .max(72),
});

export const updateStoreStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED"]),
  reason: z.string().trim().max(240).optional().default(""),
});

export const createSupplierInvoiceSchema = z.object({
  poId: z.string().uuid("Select a valid Purchase Order."),
  grnId: z.string().uuid().optional().nullable(),
  vendorInvoiceNumber: z
    .string()
    .trim()
    .min(2, "Vendor invoice number is required.")
    .max(64),
  invoiceDate: z.string().trim().min(8, "Invoice date is required."),
  dueDate: z.string().trim().optional().nullable(),
  taxAmount: z.coerce.number().min(0, "Tax cannot be negative.").max(10_000_000).default(0),
  notes: z.string().trim().max(240).optional().default(""),
  idempotencyKey: z.string().trim().min(8, "Idempotency key required.").max(80),
  items: z
    .array(
      z.object({
        poItemId: z.string().uuid(),
        invoicedQty: z.coerce.number().int().positive("Invoiced quantity must be >= 1."),
        unitCost: z.coerce.number().min(0, "Unit cost cannot be negative.").max(10_000_000),
      }),
    )
    .min(1, "Include at least one invoice line item."),
});

export const resolveSupplierInvoiceSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().max(240).optional(),
  })
  .superRefine((data, ctx) => {
    const reason = data.reason?.trim() ?? "";
    if (reason.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "Provide a meaningful justification of at least 5 characters.",
      });
    }
  });

export const recordInvoicePaymentSchema = z.object({
  paymentAmount: z.coerce.number().positive("Payment amount must be greater than zero."),
  paymentReference: z.string().trim().min(2, "Payment reference is required.").max(80),
});
