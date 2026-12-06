import { prisma } from "./db";
import type { Capability } from "./auth/permissions";

/**
 * In-app notifications for staff (the bell). Sent to every active staff member whose admin type
 * has at least one of `caps` (Super Admin gets everything), except the person who did it.
 * Never throws: a notification must not break the action that caused it.
 */
export async function notifyStaff(n: {
  caps: Capability[];
  kind: string;
  title: string;
  body?: string;
  link?: string;
  except?: string;
  /** Also text the Booking Managers (when the owner turned kitchen SMS on). */
  kitchenSms?: string;
}) {
  try {
    const users = await prisma.user.findMany({
      where: {
        active: true,
        ...(n.except && { id: { not: n.except } }),
        adminRole: { OR: [{ key: "SUPER_ADMIN" }, { capabilities: { hasSome: n.caps } }] },
      },
      select: { id: true, mobile: true, adminRole: { select: { key: true, capabilities: true } } },
    });
    if (users.length) {
      await prisma.notification.createMany({
        data: users.map((u) => ({ userId: u.id, kind: n.kind, title: n.title.slice(0, 200), body: (n.body ?? "").slice(0, 1000), link: n.link })),
      });
    }
    if (n.kitchenSms && (await getSetting("kitchenSms")) === "1") {
      const { sendStaffSms } = await import("./notify");
      const kitchen = users.filter((u) => u.adminRole.key !== "SUPER_ADMIN" && u.adminRole.capabilities.includes("KITCHEN"));
      for (const u of kitchen) await sendStaffSms(u.mobile, n.kitchenSms);
    }
  } catch (e) {
    console.error("notifyStaff failed", e);
  }
}

export async function unreadCount(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

export async function latestNotifications(userId: string, take = 10) {
  return prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
}

export async function markRead(userId: string, id?: string) {
  await prisma.notification.updateMany({ where: { userId, readAt: null, ...(id && { id }) }, data: { readAt: new Date() } });
}

export async function getSetting(key: string): Promise<string | null> {
  const r = await prisma.appSetting.findUnique({ where: { key } }).catch(() => null);
  return r?.value ?? null;
}

export async function setSetting(key: string, value: string) {
  await prisma.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
