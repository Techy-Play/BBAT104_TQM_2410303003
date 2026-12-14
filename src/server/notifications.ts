import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const ROLE_LABEL_MAP: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  INVENTORY_MANAGER: "Inventory Manager",
  PURCHASE_MANAGER: "Purchase Manager",
  STOREKEEPER: "Storekeeper",
  BILLING_CASHIER: "Billing Cashier",
  TQM_AUDITOR: "TQM Auditor",
  B2B_CUSTOMER: "B2B Customer",
  SUPPLIER: "Supplier",
  CUSTOM: "Custom Role",
};

export interface NotificationPayload {
  category: string;
  title: string;
  message: string;
  href?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  storeId?: string | null;
  eventKey: string;
  roleContext?: string;
}

export async function emitNotificationsToUsers(
  users: Array<{ id: string; role: Role; storeId?: string | null }>,
  payload: NotificationPayload,
): Promise<number> {
  if (users.length === 0) return 0;

  const uniqueUsers = Array.from(new Map(users.map((u) => [u.id, u])).values());

  try {
    const result = await prisma.notification.createMany({
      data: uniqueUsers.map((u) => ({
        userId: u.id,
        storeId: payload.storeId ?? u.storeId ?? null,
        roleContext: payload.roleContext ?? ROLE_LABEL_MAP[u.role] ?? "User",
        category: payload.category,
        title: payload.title,
        message: payload.message,
        href: payload.href ?? null,
        entityType: payload.entityType ?? null,
        entityId: payload.entityId ?? null,
        eventKey: payload.eventKey,
      })),
      skipDuplicates: true,
    });
    return result.count;
  } catch (err) {
    console.error("[NOTIFICATION_EMIT_ERROR]", err);
    return 0;
  }
}

export async function notifyRoles(
  roles: Role[],
  payload: NotificationPayload & { excludeUserId?: string },
): Promise<number> {
  if (roles.length === 0) return 0;
  try {
    const recipients = await prisma.user.findMany({
      where: {
        role: { in: roles },
        isActive: true,
        ...(payload.storeId ? { storeId: payload.storeId } : {}),
        ...(payload.excludeUserId ? { id: { not: payload.excludeUserId } } : {}),
      },
      select: { id: true, role: true, storeId: true },
    });
    return emitNotificationsToUsers(recipients, payload);
  } catch (err) {
    console.error("[NOTIFICATION_ROLE_QUERY_ERROR]", err);
    return 0;
  }
}

export async function notifyUsersByIds(
  userIds: string[],
  payload: NotificationPayload,
): Promise<number> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  try {
    const recipients = await prisma.user.findMany({
      where: {
        id: { in: uniqueIds },
        isActive: true,
      },
      select: { id: true, role: true },
    });
    return emitNotificationsToUsers(recipients, payload);
  } catch (err) {
    console.error("[NOTIFICATION_USER_QUERY_ERROR]", err);
    return 0;
  }
}

export async function notifySupplierUsers(
  supplierId: string,
  payload: NotificationPayload,
): Promise<number> {
  if (!supplierId) return 0;
  try {
    const recipients = await prisma.user.findMany({
      where: {
        role: "SUPPLIER",
        supplierId,
        isActive: true,
      },
      select: { id: true, role: true },
    });
    return emitNotificationsToUsers(recipients, payload);
  } catch (err) {
    console.error("[NOTIFICATION_SUPPLIER_QUERY_ERROR]", err);
    return 0;
  }
}

export async function checkAndNotifyLowStock(productIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  try {
    const products = await prisma.product.findMany({
      where: {
        id: { in: uniqueIds },
        status: "ACTIVE",
      },
      select: {
        id: true,
        storeId: true,
        sku: true,
        name: true,
        minStockLevel: true,
        stockBalances: {
          where: { warehouse: { isActive: true } },
          select: { quantityOnHand: true },
        },
      },
    });

    const dayBucket = new Date().toISOString().slice(0, 10);

    for (const p of products) {
      const totalOnHand = p.stockBalances.reduce((sum, b) => sum + b.quantityOnHand, 0);
      if (totalOnHand <= 0) {
        await notifyRoles(["ADMIN", "INVENTORY_MANAGER"], {
          storeId: p.storeId,
          category: "STOCK_ALERT",
          title: "Critical Stock Alert",
          message: `${p.name} (${p.sku}) is out of stock (0 units remaining).`,
          href: "/inventory",
          entityType: "Product",
          entityId: p.id,
          eventKey: `critical-stock:${p.id}:${dayBucket}`,
        });
      } else if (p.minStockLevel > 0 && totalOnHand <= p.minStockLevel) {
        await notifyRoles(["INVENTORY_MANAGER"], {
          storeId: p.storeId,
          category: "STOCK_ALERT",
          title: "Low Stock Alert",
          message: `${p.name} (${p.sku}) reached reorder level (${totalOnHand} / ${p.minStockLevel}).`,
          href: "/inventory",
          entityType: "Product",
          entityId: p.id,
          eventKey: `low-stock:${p.id}:${dayBucket}`,
        });
      }
    }
  } catch (err) {
    console.error("[NOTIFICATION_LOW_STOCK_ERROR]", err);
  }
}

export async function getUserNotifications(userId: string, limit = 25) {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: safeLimit,
      select: {
        id: true,
        roleContext: true,
        category: true,
        title: true,
        message: true,
        href: true,
        entityType: true,
        entityId: true,
        isRead: true,
        readAt: true,
        createdAt: true,
      },
    }),
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
  ]);

  return {
    unreadCount,
    notifications: notifications.map((n) => ({
      ...n,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export interface NotificationHistoryFilters {
  status?: "all" | "unread" | "read";
  category?: string | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
}

/**
 * M10 — Notification Centre history. Always scoped to the authenticated user's own
 * notifications (userId is taken from the session, never from the client).
 */
export async function getNotificationHistory(userId: string, filters: NotificationHistoryFilters = {}) {
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 20), 1), 50);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const q = filters.q?.trim().slice(0, 80) ?? "";
  const category = filters.category && filters.category !== "ALL" ? filters.category : null;

  const where = {
    userId,
    ...(filters.status === "unread" ? { isRead: false } : {}),
    ...(filters.status === "read" ? { isRead: true } : {}),
    ...(category ? { category } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" as const } },
            { message: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, rows, unreadCount, categoryRows] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        roleContext: true,
        category: true,
        title: true,
        message: true,
        href: true,
        entityType: true,
        entityId: true,
        isRead: true,
        readAt: true,
        createdAt: true,
      },
    }),
    prisma.notification.count({ where: { userId, isRead: false } }),
    prisma.notification.groupBy({
      by: ["category"],
      where: { userId },
      _count: { _all: true },
    }),
  ]);

  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    unreadCount,
    categories: categoryRows.map((c) => ({ category: c.category, count: c._count._all })),
    notifications: rows.map((n) => ({
      ...n,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export async function clearReadNotifications(userId: string) {
  const res = await prisma.notification.deleteMany({ where: { userId, isRead: true } });
  return { clearedCount: res.count };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, isRead: true },
  });
  if (!existing) return null;

  if (!existing.isRead) {
    await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
  }
  return { id: existing.id, isRead: true };
}

export async function markAllNotificationsRead(userId: string) {
  const res = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return { markedCount: res.count };
}
