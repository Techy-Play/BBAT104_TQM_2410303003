import { Role } from "@prisma/client";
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

  console.error("[API_ERROR]", error);
  return jsonError("An unexpected server error occurred.", 500);
}
