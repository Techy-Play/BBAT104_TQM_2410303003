import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  clearReadNotifications,
  emitNotificationsToUsers,
  getNotificationHistory,
  markNotificationRead,
} from "@/server/notifications";

describe("M10 — Notification Centre history, filters, pagination & isolation", () => {
  let userA!: { id: string; role: "ADMIN"; storeId: string | null };
  let userB!: { id: string; role: "ADMIN"; storeId: string | null };
  const tag = randomUUID().slice(0, 8);
  const eventKeys: string[] = [];

  beforeAll(async () => {
    const [a, b] = await Promise.all([
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "mega3ac" }, { email: "mega3ac@stockflow.demo" }] },
      }),
      prisma.user.findFirstOrThrow({
        where: { OR: [{ username: "tz_admin" }, { email: "admin@techzone.demo" }] },
      }),
    ]);
    userA = { id: a.id, role: "ADMIN", storeId: a.storeId };
    userB = { id: b.id, role: "ADMIN", storeId: b.storeId };
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { eventKey: { in: eventKeys } } });
  });

  it("filters by status/category/search, paginates, isolates users, and clears only own read items", async () => {
    for (let i = 0; i < 5; i++) {
      const key = `m10-${tag}-${i}`;
      eventKeys.push(key);
      await emitNotificationsToUsers([userA], {
        category: i % 2 === 0 ? "M10_ALPHA" : "M10_BETA",
        title: `M10 ${tag} item ${i}`,
        message: `Body ${tag} ${i}`,
        eventKey: key,
      });
    }
    const otherKey = `m10-${tag}-other`;
    eventKeys.push(otherKey);
    await emitNotificationsToUsers([userB], {
      category: "M10_ALPHA",
      title: `M10 ${tag} other-user`,
      message: "Not for user A",
      eventKey: otherKey,
    });

    const all = await getNotificationHistory(userA.id, { q: tag, pageSize: 50 });
    expect(all.total).toBe(5);
    expect(all.notifications.every((n) => !n.title.includes("other-user"))).toBe(true);

    const alpha = await getNotificationHistory(userA.id, { q: tag, category: "M10_ALPHA" });
    expect(alpha.total).toBe(3);

    const paged = await getNotificationHistory(userA.id, { q: tag, pageSize: 2, page: 3 });
    expect(paged.totalPages).toBe(3);
    expect(paged.notifications).toHaveLength(1);

    const first = all.notifications[0]!;
    await markNotificationRead(userA.id, first.id);
    // another user cannot mark user A's notification
    expect(await markNotificationRead(userB.id, all.notifications[1]!.id)).toBeNull();

    const unread = await getNotificationHistory(userA.id, { q: tag, status: "unread" });
    expect(unread.total).toBe(4);
    const read = await getNotificationHistory(userA.id, { q: tag, status: "read" });
    expect(read.total).toBe(1);

    const bBefore = await getNotificationHistory(userB.id, { q: tag });
    await clearReadNotifications(userA.id);
    const afterClear = await getNotificationHistory(userA.id, { q: tag });
    expect(afterClear.total).toBe(4);
    const bAfter = await getNotificationHistory(userB.id, { q: tag });
    expect(bAfter.total).toBe(bBefore.total);
  });
});
