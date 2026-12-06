import { Card, Empty, StatusChip } from "@/components/ui";
import { fmtDate, fmtDateTime, plural } from "@/lib/format";
import { addDays, toDhakaDate } from "@/domain";
import { dbDate } from "@/server/config";
import { prisma } from "@/server/db";

/** Dashboard for staff without money or approval permissions (Booking Manager): who boards, who is on board. */
export async function CrewToday({ now }: { now: Date }) {
  const today = toDhakaDate(now);
  const [onBoard, boarding] = await Promise.all([
    prisma.booking.findMany({
      where: { status: "CHECKED_IN" },
      include: { leadGuest: { select: { name: true } }, guests: { select: { id: true } }, nights: { include: { cabin: { select: { name: true } } } } },
      orderBy: { tripDate: "asc" },
    }),
    prisma.booking.findMany({
      where: { tripDate: { gte: dbDate(today), lte: dbDate(addDays(today, 1)) }, status: { in: ["CONFIRMED_PAID", "CONFIRMED_BALANCE_DUE"] } },
      include: { leadGuest: { select: { name: true } }, guests: { select: { id: true } }, nights: { include: { cabin: { select: { name: true } } } } },
      orderBy: [{ tripDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  const row = (b: (typeof onBoard)[number], extra: string) => (
    <a key={b.id} href={`/admin/bookings/${b.id}`} className="flex flex-wrap items-center gap-3 border-t border-hair px-5 py-3 text-ink no-underline hover:bg-sand hover:text-ink">
      <div className="min-w-[200px] flex-1">
        <div className="font-semibold">{b.leadGuest.name}</div>
        <div className="text-[13px] text-ink-2">{b.reference} · {b.type === "FULL_BOAT" ? "Full Boat" : b.nights.map((n) => n.cabin.name).join(", ")} · {plural(b.guests.length, "guest")}</div>
      </div>
      <span className="text-[13px] text-ink-muted">{extra}</span>
      <StatusChip status={b.status} />
    </a>
  );
  return (
    <div className="flex flex-wrap items-start gap-5">
      <Card title={`On board now · ${onBoard.length}`} pad={false} className="min-w-0 flex-[1_1_420px]">
        {onBoard.length ? onBoard.map((b) => row(b, `Checked in ${fmtDateTime(b.checkedInAt)}`)) : <Empty>Nobody is on board.</Empty>}
        <div className="px-5 py-3"><a href="/admin/boarding" className="text-sm font-semibold">Go to boarding & check-out →</a></div>
      </Card>
      <Card title={`Boarding today & tomorrow · ${boarding.length}`} pad={false} className="min-w-0 flex-[1_1_420px]">
        {boarding.length ? boarding.map((b) => row(b, b.tripDate.toISOString().slice(0, 10) === today ? "Today, 13:00" : `${fmtDate(b.tripDate)}, 13:00`)) : <Empty>No confirmed trips today or tomorrow.</Empty>}
      </Card>
    </div>
  );
}
