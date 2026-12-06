import Link from "next/link";
import { Card, Empty } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { prisma } from "@/server/db";
import { readNotificationsAction } from "../../_actions/kitchen";
import { AutoRefresh } from "../../_lib/auto-refresh";

const PAGE = 40;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.notification.count({ where: { userId: user.id } }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <AutoRefresh seconds={30} />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">{unread} unread</div>
          <h1 className="h1 mt-0.5">Notifications</h1>
        </div>
        {unread > 0 && <form action={readNotificationsAction}><input type="hidden" name="back" value="/admin/notifications" /><button className="btn-ghost">Mark all as read</button></form>}
      </header>
      <Card pad={false}>
        {rows.length === 0 && <Empty>No notifications yet. Check-ins, food orders, new requests and payments appear here.</Empty>}
        <ul>
          {rows.map((n) => (
            <li key={n.id} className={`flex flex-wrap items-start gap-3 border-b border-hair px-5 py-3.5 ${n.readAt ? "" : "bg-lake-faint"}`}>
              <span className={`mt-1.5 h-2 w-2 flex-none rounded-full ${n.readAt ? "bg-transparent" : "bg-lake"}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{n.link ? <a href={n.link} className="text-ink">{n.title}</a> : n.title}</div>
                {n.body && <div className="mt-0.5 text-[13px] text-ink-2">{n.body}</div>}
                <div className="mt-1 text-xs text-ink-muted">{fmtDateTime(n.createdAt, true)}</div>
              </div>
              {!n.readAt && (
                <form action={readNotificationsAction}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={`/admin/notifications${page > 1 ? `?page=${page}` : ""}`} />
                  <button className="text-xs font-semibold text-lake underline">Mark read</button></form>
              )}
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <div className="flex justify-between px-5 py-3 text-sm">
            {page > 1 ? <Link href={`?page=${page - 1}`}>← Newer</Link> : <span />}
            <span className="text-ink-muted">Page {page} of {pages}</span>
            {page < pages ? <Link href={`?page=${page + 1}`}>Older →</Link> : <span />}
          </div>
        )}
      </Card>
    </div>
  );
}
