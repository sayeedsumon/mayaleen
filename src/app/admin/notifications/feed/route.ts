import { getCurrentUser } from "@/server/auth/current-user";
import { latestNotifications, unreadCount } from "@/server/staff-notify";

export const dynamic = "force-dynamic";

/** The bell's data for the signed-in staff member: unread count and the latest items. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const [unread, items] = await Promise.all([unreadCount(user.id), latestNotifications(user.id, 8)]);
  return Response.json(
    { unread, items: items.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.readAt, at: n.createdAt.toISOString() })) },
    { headers: { "cache-control": "no-store" } },
  );
}
