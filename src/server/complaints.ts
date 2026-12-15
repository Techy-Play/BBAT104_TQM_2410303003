import { randomUUID } from "node:crypto";
import type {
  ComplaintCategory,
  ComplaintPriority,
  ComplaintStatus,
  Prisma,
  Role,
} from "@prisma/client";
import type { requireAuth } from "@/lib/auth";
import { ForbiddenError } from "@/lib/auth";
import {
  ASSIGNEE_ROLE_LABELS,
  COMPLAINT_CATEGORY_LABELS,
  canHandleComplaint,
  resolveComplaintAssignee,
} from "@/lib/complaint-routing";
import { prisma } from "@/lib/prisma";
import { ValidationError } from "@/lib/validations";
import { emitNotificationsToUsers, notifyRoles } from "@/server/notifications";

export type ComplaintActor = Awaited<ReturnType<typeof requireAuth>>;

function makeComplaintNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = randomUUID().slice(0, 4).toUpperCase();
  return `CMP-${y}${m}${d}-${suffix}`;
}

export async function listComplaintsForActor(actor: ComplaintActor) {
  let where: Prisma.ComplaintWhereInput;

  if (actor.isSuperAdmin || actor.role === "SUPER_ADMIN") {
    where = {
      OR: [{ assignedRole: "SUPER_ADMIN" }, { createdById: actor.id }],
    };
  } else if (actor.role === "ADMIN" && actor.storeId) {
    where = {
      OR: [
        { createdById: actor.id },
        {
          storeId: actor.storeId,
          assignedRole: { in: ["ADMIN", "INVENTORY_MANAGER", "PURCHASE_MANAGER"] },
        },
      ],
    };
  } else if (
    (actor.role === "INVENTORY_MANAGER" || actor.role === "PURCHASE_MANAGER") &&
    actor.storeId
  ) {
    where = {
      OR: [
        { createdById: actor.id },
        { storeId: actor.storeId, assignedRole: actor.role },
      ],
    };
  } else {
    where = { createdById: actor.id };
  }

  const rows = await prisma.complaint.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    take: 100,
    include: {
      store: { select: { id: true, code: true, name: true } },
      createdBy: { select: { id: true, name: true, username: true, role: true } },
      resolvedBy: { select: { id: true, name: true, username: true, role: true } },
    },
  });

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    canManage: canHandleComplaint(actor, {
      storeId: row.storeId,
      assignedRole: row.assignedRole,
      createdById: row.createdById,
    }),
  }));
}

export async function createComplaint(
  actor: ComplaintActor,
  input: {
    category: ComplaintCategory;
    priority: ComplaintPriority;
    subject: string;
    description: string;
    relatedEntity?: string;
    storeId?: string | null;
  },
) {
  const assignedRole: Role = resolveComplaintAssignee(input.category, actor.role);

  let effectiveStoreId: string | null = actor.storeId ?? null;
  if (!effectiveStoreId && input.storeId && actor.role === "B2B_CUSTOMER") {
    const store = await prisma.store.findFirst({
      where: { id: input.storeId, status: "ACTIVE" },
      select: { id: true },
    });
    if (store) {
      effectiveStoreId = store.id;
    }
  }

  const complaint = await prisma.$transaction(async (tx) => {
    const created = await tx.complaint.create({
      data: {
        complaintNumber: makeComplaintNumber(),
        storeId: effectiveStoreId,
        createdById: actor.id,
        createdByRole: actor.role,
        category: input.category,
        priority: input.priority,
        status: "OPEN",
        subject: input.subject.trim(),
        description: input.description.trim(),
        relatedEntity: input.relatedEntity?.trim() || null,
        assignedRole,
      },
      include: {
        store: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true, username: true, role: true } },
        resolvedBy: { select: { id: true, name: true, username: true, role: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        storeId: effectiveStoreId,
        action: "COMPLAINT_CREATED",
        entityType: "COMPLAINT",
        entityId: created.id,
        afterJson: {
          complaintNumber: created.complaintNumber,
          category: created.category,
          priority: created.priority,
          assignedRole: created.assignedRole,
        },
        reason: `Filed ${COMPLAINT_CATEGORY_LABELS[created.category]} complaint routed to ${ASSIGNEE_ROLE_LABELS[assignedRole]}`,
      },
    });

    return created;
  });

  await notifyRoles([assignedRole], {
    category: "COMPLAINT",
    title: `New ${COMPLAINT_CATEGORY_LABELS[complaint.category]} Complaint`,
    message: `${complaint.complaintNumber}: ${complaint.subject} (filed by ${actor.name})`,
    href: "/complaints",
    entityType: "COMPLAINT",
    entityId: complaint.id,
    storeId: assignedRole === "SUPER_ADMIN" ? null : effectiveStoreId,
    eventKey: `complaint-created:${complaint.id}`,
    excludeUserId: actor.id,
  });

  return {
    ...complaint,
    createdAt: complaint.createdAt.toISOString(),
    updatedAt: complaint.updatedAt.toISOString(),
    resolvedAt: null,
    canManage: false,
  };
}

export async function updateComplaintStatus(
  actor: ComplaintActor,
  complaintId: string,
  input: {
    status: ComplaintStatus;
    resolutionNote?: string;
  },
) {
  const existing = await prisma.complaint.findUnique({
    where: { id: complaintId },
  });
  if (!existing) {
    throw new ValidationError("Complaint not found.");
  }

  if (
    !canHandleComplaint(actor, {
      storeId: existing.storeId,
      assignedRole: existing.assignedRole,
      createdById: existing.createdById,
    })
  ) {
    throw new ForbiddenError(
      "You are not authorized to update or resolve this complaint.",
    );
  }

  const isTerminal = input.status === "RESOLVED" || input.status === "CLOSED";
  const providedNote = input.resolutionNote?.trim() ?? "";
  const effectiveNote = providedNote || existing.resolutionNote?.trim() || "";
  if (isTerminal && effectiveNote.length < 3) {
    throw new ValidationError(
      "Please enter a resolution note (at least 3 characters) when resolving or closing a complaint.",
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.complaint.update({
      where: { id: complaintId },
      data: {
        status: input.status,
        resolutionNote: effectiveNote || existing.resolutionNote,
        resolvedById: isTerminal ? actor.id : existing.resolvedById,
        resolvedAt: isTerminal ? new Date() : existing.resolvedAt,
      },
      include: {
        store: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true, username: true, role: true } },
        resolvedBy: { select: { id: true, name: true, username: true, role: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        storeId: existing.storeId,
        action: "COMPLAINT_STATUS_UPDATED",
        entityType: "COMPLAINT",
        entityId: saved.id,
        beforeJson: { status: existing.status, resolutionNote: existing.resolutionNote },
        afterJson: { status: saved.status, resolutionNote: saved.resolutionNote },
        reason: saved.resolutionNote ?? `Complaint moved to ${saved.status}`,
      },
    });

    return saved;
  });

  await emitNotificationsToUsers(
    [{ id: existing.createdById, role: existing.createdByRole, storeId: existing.storeId }],
    {
      category: "COMPLAINT",
      title: `Complaint ${updated.complaintNumber} ${updated.status}`,
      message: updated.resolutionNote
        ? `${updated.subject} — ${updated.resolutionNote}`
        : `${updated.subject} status updated to ${updated.status}.`,
      href: "/complaints",
      entityType: "COMPLAINT",
      entityId: updated.id,
      storeId: existing.storeId,
      eventKey: `complaint-status:${updated.id}:${updated.status}:${updated.updatedAt.getTime()}`,
    },
  );

  return {
    ...updated,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
    resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
    canManage: canHandleComplaint(actor, {
      storeId: updated.storeId,
      assignedRole: updated.assignedRole,
      createdById: updated.createdById,
    }),
  };
}
