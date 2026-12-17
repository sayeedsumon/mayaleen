import { addDays, addMonths, dayTypeOf, toDhakaDate, type ISODate } from "@/domain";
import { dbDate, iso, loadPricingConfig } from "./config";
import { prisma } from "./db";

/** Ready-made date ranges for the reports page. Trips are counted by their trip date. */
export const RANGE_PRESETS = [
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["next-month", "Next month"],
  ["last-3", "Last 3 months"],
  ["this-year", "This year"],
  ["last-year", "Last year"],
  ["custom", "Custom dates"],
] as const;

const isIso = (s?: string): s is ISODate => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const monthEnd = (first: ISODate) => addDays(addMonths(first, 1), -1);

/** Works out the from/to dates from the page's query string. Ranges are capped at about 2 years. */
export function resolveRange(sp: { range?: string; from?: string; to?: string }, now = new Date()) {
  const today = toDhakaDate(now);
  const thisMonth = `${today.slice(0, 7)}-01` as ISODate;
  let range = sp.range ?? (isIso(sp.from) && isIso(sp.to) ? "custom" : "this-month");
  let from: ISODate, to: ISODate;
  switch (range) {
    case "last-month": from = addMonths(thisMonth, -1); to = monthEnd(from); break;
    case "next-month": from = addMonths(thisMonth, 1); to = monthEnd(from); break;
    case "last-3": from = addMonths(thisMonth, -2); to = monthEnd(thisMonth); break;
    case "this-year": from = `${today.slice(0, 4)}-01-01` as ISODate; to = `${today.slice(0, 4)}-12-31` as ISODate; break;
    case "last-year": { const y = Number(today.slice(0, 4)) - 1; from = `${y}-01-01` as ISODate; to = `${y}-12-31` as ISODate; break; }
    case "custom":
      if (isIso(sp.from) && isIso(sp.to)) { from = sp.from; to = sp.to; if (from > to) [from, to] = [to, from]; break; }
      range = "this-month"; from = thisMonth; to = monthEnd(thisMonth); break;
    default: range = "this-month"; from = thisMonth; to = monthEnd(thisMonth);
  }
  if (to > addDays(from, 740)) to = addDays(from, 740);
  return { range, from, to };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DEAD = ["REJECTED", "EXPIRED"] as const;
const LOST = ["CANCELLED", "NO_SHOW"];

export type ReportRow = Awaited<ReturnType<typeof buildReport>>["rows"][number];

/** Every number on the reports page, for trips between `from` and `to` (inclusive). */
export async function buildReport(from: ISODate, to: ISODate) {
  const where = { tripDate: { gte: dbDate(from), lte: dbDate(to) } };
  const [all, cabins, cfg, blocked] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: [{ tripDate: "asc" }, { createdAt: "asc" }],
      include: {
        leadGuest: { select: { id: true, name: true, mobile: true } },
        guests: { select: { id: true } },
        nights: { select: { id: true } },
        lines: { select: { kind: true, total: true } },
        invoices: { orderBy: { revision: "desc" }, take: 1, select: { total: true } },
        foodOrders: { where: { status: { not: "CANCELLED" } }, select: { lines: { select: { name: true, qty: true, unitPrice: true, custom: true } } } },
        extraCharges: { select: { kind: true, label: true, qty: true, unitPrice: true } },
      },
    }),
    prisma.cabin.count({ where: { active: true } }),
    loadPricingConfig(prisma),
    prisma.dateBlock.findMany({ where: { tripDate: { gte: dbDate(from), lte: dbDate(to) } }, select: { tripDate: true } }),
  ]);
  const expenseRows = await prisma.expense.findMany({ where: { date: { gte: dbDate(from), lte: dbDate(to) } }, select: { amount: true, head: { select: { name: true } } } });
  const expenseByHead = new Map<string, number>();
  for (const e of expenseRows) expenseByHead.set(e.head.name, (expenseByHead.get(e.head.name) ?? 0) + e.amount);
  const ids = all.map((b) => b.id);
  const payments = ids.length
    ? await prisma.payment.findMany({
        where: { status: "VERIFIED", invoice: { bookingId: { in: ids } } },
        select: { amountReceived: true, isRefund: true, method: true, invoice: { select: { bookingId: true } } },
      })
    : [];
  const paidIn = new Map<string, number>(), refunded = new Map<string, number>(), methodsOf = new Map<string, Set<string>>();
  for (const p of payments) {
    const id = p.invoice.bookingId, amt = p.amountReceived ?? 0;
    if (p.isRefund) refunded.set(id, (refunded.get(id) ?? 0) + amt);
    else {
      paidIn.set(id, (paidIn.get(id) ?? 0) + amt);
      if (!methodsOf.has(id)) methodsOf.set(id, new Set());
      methodsOf.get(id)!.add(p.method);
    }
  }

  // One row per booking: also what the Excel download is made of.
  const rows = all.map((b) => {
    const date = iso(b.tripDate) as ISODate;
    const food = sum(b.foodOrders.flatMap((o) => o.lines.map((l) => l.qty * l.unitPrice)));
    const charges = sum(b.extraCharges.map((c) => c.qty * c.unitPrice));
    const packageTotal = sum(b.lines.filter((l) => l.kind !== "EXTRA").map((l) => l.total));
    const billedExtras = sum(b.lines.filter((l) => l.kind === "EXTRA").map((l) => l.total));
    const invoice = b.invoices[0]?.total ?? 0;
    const paid = paidIn.get(b.id) ?? 0, refund = refunded.get(b.id) ?? 0;
    const dead = (DEAD as readonly string[]).includes(b.status), lost = LOST.includes(b.status);
    const live = !dead && !lost;
    // What the trip is worth: the invoice (or the price so far), plus extras not yet on the invoice.
    const value = live ? Math.max(invoice || packageTotal + billedExtras, 0) + Math.max(0, food + charges - billedExtras) : 0;
    return {
      id: b.id, reference: b.reference, date, weekday: WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()],
      dayType: dayTypeOf(date, cfg.holidays), type: b.type, status: b.status, source: b.source,
      lead: b.leadGuest, guests: b.guests.length, cabins: b.nights.length,
      packageTotal: live ? packageTotal : 0, food: live ? food : 0, charges: live ? charges : 0,
      invoice, value, paid, refund, due: live && b.status !== "PENDING_APPROVAL" ? Math.max(0, value - (paid - refund)) : 0,
      methods: [...(methodsOf.get(b.id) ?? [])], createdAt: b.createdAt,
      leadDays: Math.max(0, daysBetween(toDhakaDate(b.createdAt), date)),
      live, lost, dead, approved: live && b.status !== "PENDING_APPROVAL",
      paymentDueAt: b.status === "CONFIRMED_BALANCE_DUE" ? b.balanceDueAt : b.paymentDueAt,
      foodLines: live ? b.foodOrders.flatMap((o) => o.lines) : [],
    };
  });

  const live = rows.filter((r) => r.live), approved = rows.filter((r) => r.approved);
  const days = daysBetween(from, to) + 1;
  const blockedDays = new Set(blocked.map((d) => iso(d.tripDate))).size;
  const capacity = cabins * Math.max(0, days - blockedDays);
  const cabinNights = sum(live.map((r) => r.cabins));
  const guests = sum(live.map((r) => r.guests));
  const booked = sum(approved.map((r) => r.value));
  const collected = sum(rows.map((r) => r.paid));
  const refunds = sum(rows.map((r) => r.refund));

  // Money received for these trips, by how it was paid.
  const byMethod: Record<string, number> = {};
  for (const p of payments) if (!p.isRefund) byMethod[p.method] = (byMethod[p.method] ?? 0) + (p.amountReceived ?? 0);

  const group = <K extends string>(key: (r: (typeof rows)[number]) => K, list = live) => {
    const m = new Map<K, { count: number; guests: number; value: number; cabins: number }>();
    for (const r of list) {
      const g = m.get(key(r)) ?? { count: 0, guests: 0, value: 0, cabins: 0 };
      g.count++; g.guests += r.guests; g.cabins += r.cabins; g.value += r.approved ? r.value : 0;
      m.set(key(r), g);
    }
    return m;
  };
  const byPackage = group((r) => r.type);
  const bySource = group((r) => r.source);
  const byDayType = group((r) => r.dayType);

  // How often each weekday falls in the range, to turn cabins sold into an occupancy %.
  const weekdayDays = Array(7).fill(0);
  for (let i = 0; i < days; i++) weekdayDays[new Date(`${addDays(from, i)}T00:00:00Z`).getUTCDay()]++;
  const byWeekday = WEEKDAYS.map((name, i) => {
    const rs = live.filter((r) => r.weekday === name);
    const cap = cabins * weekdayDays[i];
    return { name, trips: rs.length, guests: sum(rs.map((r) => r.guests)), cabins: sum(rs.map((r) => r.cabins)), value: sum(rs.filter((r) => r.approved).map((r) => r.value)), occupancy: cap ? Math.round((sum(rs.map((r) => r.cabins)) / cap) * 100) : 0 };
  });

  const perNight = days <= 62 ? Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const d = live.filter((r) => r.date === date);
    return { date, full: d.some((r) => r.type === "FULL_BOAT"), confirmed: sum(d.filter((r) => r.approved).map((r) => r.cabins)), pending: sum(d.filter((r) => !r.approved).map((r) => r.cabins)) };
  }) : null;

  const nightMap = new Map<string, { date: ISODate; guests: number; cabins: number; value: number; trips: number }>();
  for (const r of live) {
    const n = nightMap.get(r.date) ?? { date: r.date, guests: 0, cabins: 0, value: 0, trips: 0 };
    n.guests += r.guests; n.cabins += r.cabins; n.trips++; n.value += r.approved ? r.value : 0;
    nightMap.set(r.date, n);
  }
  const busiest = [...nightMap.values()].sort((a, b) => b.guests - a.guests || b.value - a.value).slice(0, 6);

  const statusCount: Record<string, number> = {};
  for (const r of rows) statusCount[r.status] = (statusCount[r.status] ?? 0) + 1;
  const requests = rows.length;
  const cancelled = statusCount.CANCELLED ?? 0, noShow = statusCount.NO_SHOW ?? 0;
  const rejected = statusCount.REJECTED ?? 0, expired = statusCount.EXPIRED ?? 0;

  // Guests: who came, who came back, who spent the most.
  const leadIds = [...new Set(live.map((r) => r.lead.id))];
  const history = leadIds.length
    ? await prisma.booking.groupBy({ by: ["leadGuestId"], where: { leadGuestId: { in: leadIds }, status: { notIn: ["REJECTED", "EXPIRED", "CANCELLED", "NO_SHOW"] } }, _count: { _all: true } })
    : [];
  const tripsEver = new Map(history.map((h) => [h.leadGuestId, h._count._all]));
  const spend = new Map<string, { id: string; name: string; mobile: string; trips: number; guests: number; value: number; ever: number }>();
  for (const r of live) {
    const s = spend.get(r.lead.id) ?? { id: r.lead.id, name: r.lead.name, mobile: r.lead.mobile, trips: 0, guests: 0, value: 0, ever: tripsEver.get(r.lead.id) ?? 1 };
    s.trips++; s.guests += r.guests; s.value += r.approved ? r.value : 0;
    spend.set(r.lead.id, s);
  }
  const topGuests = [...spend.values()].sort((a, b) => b.value - a.value || b.trips - a.trips).slice(0, 10);
  const repeat = [...spend.values()].filter((s) => s.ever > 1).length;

  // Food: what sells.
  const foodMap = new Map<string, { name: string; qty: number; value: number; custom: boolean }>();
  for (const l of live.flatMap((r) => r.foodLines)) {
    const f = foodMap.get(l.name) ?? { name: l.name, qty: 0, value: 0, custom: l.custom };
    f.qty += l.qty; f.value += l.qty * l.unitPrice;
    foodMap.set(l.name, f);
  }
  const topFood = [...foodMap.values()].sort((a, b) => b.value - a.value || b.qty - a.qty);
  const extraTypes = new Map<string, number>();
  for (const b of all) if (!(DEAD as readonly string[]).includes(b.status) && !LOST.includes(b.status)) for (const c of b.extraCharges) extraTypes.set(c.kind === "EXTRA_GUEST" ? "Extra guests" : c.label, (extraTypes.get(c.kind === "EXTRA_GUEST" ? "Extra guests" : c.label) ?? 0) + c.qty * c.unitPrice);

  return {
    from, to, days, cabins, blockedDays,
    expenses: {
      total: sum(expenseRows.map((e) => e.amount)), count: expenseRows.length,
      byHead: [...expenseByHead.entries()].sort((x, y) => y[1] - x[1]),
    },
    rows,
    money: {
      booked, collected, refunds, net: collected - refunds,
      outstanding: sum(rows.map((r) => r.due)),
      packages: sum(approved.map((r) => r.packageTotal)),
      food: sum(approved.map((r) => r.food)), charges: sum(approved.map((r) => r.charges)),
      pipeline: sum(live.filter((r) => !r.approved).map((r) => r.packageTotal)),
      byMethod,
    },
    counts: {
      requests, live: live.length, approved: approved.length, pending: live.length - approved.length,
      cancelled, noShow, rejected, expired, statusCount,
      cancelRate: requests ? Math.round(((cancelled + noShow) / requests) * 100) : 0,
      approvalRate: requests ? Math.round((approved.length / Math.max(1, approved.length + rejected + expired)) * 100) : 0,
    },
    occupancy: { cabinNights, capacity, pct: capacity ? Math.round((cabinNights / capacity) * 100) : 0, tripDays: nightMap.size },
    averages: {
      groupSize: live.length ? Math.round((guests / live.length) * 10) / 10 : 0,
      perGuest: approved.length ? Math.round(booked / Math.max(1, sum(approved.map((r) => r.guests)))) : 0,
      perBooking: approved.length ? Math.round(booked / approved.length) : 0,
      leadDays: live.length ? Math.round(sum(live.map((r) => r.leadDays)) / live.length) : 0,
    },
    guests: { total: guests, leads: spend.size, repeat, topGuests, all: [...spend.values()].sort((a, b) => b.value - a.value || b.trips - a.trips) },
    byPackage, bySource, byDayType, byWeekday, perNight, busiest,
    topFood, extraTypes: [...extraTypes.entries()].sort((a, b) => b[1] - a[1]),
    owed: rows.filter((r) => r.due > 0).sort((a, b) => (a.paymentDueAt ?? new Date(a.date)).getTime() - (b.paymentDueAt ?? new Date(b.date)).getTime()),
  };
}
export type Report = Awaited<ReturnType<typeof buildReport>>;

/** Month-by-month totals for the 12 months ending with `to`'s month. */
export async function monthlyTrend(to: ISODate) {
  const last = `${to.slice(0, 7)}-01` as ISODate;
  const first = addMonths(last, -11);
  const bookings = await prisma.booking.findMany({
    where: { tripDate: { gte: dbDate(first), lte: dbDate(monthEnd(last)) }, status: { notIn: ["REJECTED", "EXPIRED", "CANCELLED", "NO_SHOW"] } },
    select: { id: true, tripDate: true, status: true, invoices: { orderBy: { revision: "desc" }, take: 1, select: { total: true } }, _count: { select: { guests: true } } },
  });
  const payments = bookings.length
    ? await prisma.payment.findMany({ where: { status: "VERIFIED", invoice: { bookingId: { in: bookings.map((b) => b.id) } } }, select: { amountReceived: true, isRefund: true, invoice: { select: { booking: { select: { tripDate: true } } } } } })
    : [];
  const spent = await prisma.expense.findMany({ where: { date: { gte: dbDate(first), lte: dbDate(monthEnd(last)) } }, select: { date: true, amount: true } });
  return Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(first, i).slice(0, 7);
    const expenses = sum(spent.filter((e) => iso(e.date).startsWith(m)).map((e) => e.amount));
    const bs = bookings.filter((b) => iso(b.tripDate).startsWith(m));
    return {
      month: m,
      trips: bs.length,
      guests: sum(bs.map((b) => b._count.guests)),
      booked: sum(bs.filter((b) => b.status !== "PENDING_APPROVAL").map((b) => b.invoices[0]?.total ?? 0)),
      collected: sum(payments.filter((p) => iso(p.invoice.booking.tripDate).startsWith(m)).map((p) => (p.isRefund ? -1 : 1) * (p.amountReceived ?? 0))),
      expenses,
    };
  });
}
