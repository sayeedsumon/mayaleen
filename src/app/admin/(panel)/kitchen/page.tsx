import { Banner, Card, Chip, Empty } from "@/components/ui";
import { fmtDateTime, tk, plural } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { foodStatusAction } from "../../_actions/kitchen";
import { AutoRefresh } from "../../_lib/auto-refresh";

const TONE = { NEW: "amber", PREPARING: "sky", SERVED: "leaf", CANCELLED: "rose" } as const;
const LABEL = { NEW: "New", PREPARING: "Preparing", SERVED: "Served", CANCELLED: "Cancelled" } as const;

/** The kitchen screen: open orders first (oldest first), then today's finished ones. Refreshes itself. */
export default async function KitchenPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser("KITCHEN");
  const sp = await searchParams;
  const since = new Date(Date.now() - 24 * 3_600_000);
  const orders = await prisma.foodOrder.findMany({
    where: { OR: [{ status: { in: ["NEW", "PREPARING"] } }, { updatedAt: { gte: since } }] },
    include: {
      lines: true,
      booking: { select: { id: true, reference: true, type: true, status: true, leadGuest: { select: { name: true } }, nights: { include: { cabin: { select: { name: true } } } }, guests: { select: { id: true } } } },
    },
    orderBy: [{ serveAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
  });
  const open = orders.filter((o) => o.status === "NEW" || o.status === "PREPARING");
  const done = orders.filter((o) => !open.includes(o));
  const money = can(user, "VIEW_MONEY");
  const back = "/admin/kitchen";

  const card = (o: (typeof orders)[number]) => {
    const b = o.booking;
    return (
      <article key={o.id} className={`card flex flex-col gap-3 p-4 ${o.status === "NEW" ? "border-amber-line" : ""}`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{b.leadGuest.name}</div>
            <div className="text-[13px] text-ink-2">{b.type === "FULL_BOAT" ? "Full Boat" : b.nights.map((n) => n.cabin.name).join(", ")} · {plural(b.guests.length, "guest")} · {b.reference}</div>
          </div>
          <Chip tone={TONE[o.status as keyof typeof TONE]}>{LABEL[o.status as keyof typeof LABEL]}</Chip>
        </div>
        <ul className="flex flex-col gap-1 text-[15px]">
          {o.lines.map((l) => <li key={l.id}><b>{l.qty} ×</b> {l.name}{money ? <span className="text-xs text-ink-muted"> · {tk(l.unitPrice * l.qty)}</span> : null}</li>)}
        </ul>
        {o.note && <p className="rounded-lg bg-sand px-3 py-2 text-[13px]"><b>Note:</b> {o.note}</p>}
        <div className="text-xs text-ink-muted">
          {o.serveAt ? <b className="text-ink">Serve at {fmtDateTime(o.serveAt)}</b> : "Serve when ready"} · ordered by {o.createdByName} {fmtDateTime(o.createdAt)}
          {o.servedAt && ` · served by ${o.servedByName} ${fmtDateTime(o.servedAt)}`}
        </div>
        {(o.status === "NEW" || o.status === "PREPARING") && (
          <div className="flex flex-wrap gap-2">
            {o.status === "NEW" && (
              <form action={foodStatusAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="PREPARING" /><input type="hidden" name="back" value={back} />
                <button className="btn-ghost h-11">Start preparing</button></form>
            )}
            <form action={foodStatusAction}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value="SERVED" /><input type="hidden" name="back" value={back} />
              <button className="btn h-11">Mark served</button></form>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <AutoRefresh seconds={30} />
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>
      <header>
        <div className="eyebrow">Updates by itself every 30 seconds</div>
        <h1 className="h1 mt-0.5">Kitchen</h1>
      </header>
      <Card title={`To make · ${open.length}`} pad={false}>
        {open.length ? <div className="grid grid-cols-1 gap-3 p-4 pt-0 md:grid-cols-2 xl:grid-cols-3">{open.map(card)}</div> : <Empty>No open orders. New orders appear here and in your notifications.</Empty>}
      </Card>
      {done.length > 0 && (
        <Card title={`Done in the last 24 hours · ${done.length}`} pad={false}>
          <div className="grid grid-cols-1 gap-3 p-4 pt-0 opacity-80 md:grid-cols-2 xl:grid-cols-3">{done.map(card)}</div>
        </Card>
      )}
    </div>
  );
}
