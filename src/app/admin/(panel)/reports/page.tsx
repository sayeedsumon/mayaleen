import type { ReactNode } from "react";
import { Card, Empty, Icon, PageHeader, Stat, STATUS } from "@/components/ui";
import { DAYTYPE_LABEL, fmtDate, fmtDateTime, plural, SOURCE_LABEL, tk } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { buildReport, monthlyTrend, RANGE_PRESETS, resolveRange } from "@/server/reports-service";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PKG: Record<string, string> = { SHARED: "Shared cabins", FULL_BOAT: "Full Boat" };
const METHOD: Record<string, string> = { BANK: "Bank transfer", CASH: "Cash", BKASH: "bKash", NAGAD: "Nagad" };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

function Bars({ rows, tone = "bg-lake" }: { rows: { label: string; value: number; text: string }[]; tone?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <Empty>Nothing in these dates.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-3 text-[13px]"><span className="min-w-0 truncate">{r.label}</span><span className="tabnum whitespace-nowrap font-semibold">{r.text}</span></div>
          <div className="h-2 rounded bg-hair"><div className={`h-2 rounded ${tone}`} style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function Table({ head, rows, empty = "Nothing in these dates.", right = [] }: { head: string[]; rows: ReactNode[][]; empty?: string; right?: number[] }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  const align = (i: number) => (right.includes(i) ? "text-right" : "text-left");
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full border-collapse text-[13px] sm:text-sm">
        <thead><tr className="text-xs text-ink-muted">{head.map((h, i) => <th key={h} className={`whitespace-nowrap border-b border-line px-2 py-2 font-semibold first:pl-5 last:pr-5 ${align(i)}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, i) => <td key={i} className={`tabnum border-b border-hair px-2 py-2.5 first:pl-5 last:pr-5 ${i > 0 ? "whitespace-nowrap" : ""} ${align(i)} ${i === 0 ? "font-medium" : "text-ink-2"}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-3 py-1.5 text-sm ${strong ? "border-t border-line pt-2.5 font-semibold" : "text-ink-2"}`}><span>{label}</span><span className="tabnum">{value}</span></div>;
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; month?: string }> }) {
  await requireUser("REPORTS");
  const sp = await searchParams;
  // Old links used ?month=YYYY-MM.
  if (sp.month && /^\d{4}-\d{2}$/.test(sp.month) && !sp.range) {
    const d = new Date(`${sp.month}-01T00:00:00Z`);
    sp.range = "custom"; sp.from = `${sp.month}-01`; sp.to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  }
  const { range, from, to } = resolveRange(sp);
  const [r, trend] = await Promise.all([buildReport(from, to), monthlyTrend(to)]);
  const q = `range=${range}&from=${from}&to=${to}`;
  const extras = r.money.food + r.money.charges;
  const trendMax = Math.max(1, ...trend.map((m) => Math.max(m.booked, m.collected)));
  const label = `${fmtDate(from)} ${from.slice(0, 4) !== to.slice(0, 4) ? from.slice(0, 4) : ""} – ${fmtDate(to)} ${to.slice(0, 4)}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader eyebrow={`Trips from ${label} · ${r.days} days`} title="Reports">
        <details className="relative">
          <summary className="btn-ghost cursor-pointer list-none"><Icon name="download" size={16} />Download for Excel</summary>
          <div className="absolute right-0 z-20 mt-2 flex w-64 flex-col rounded-xl border border-line bg-white p-1.5 shadow-lg">
            {[["bookings", "Every booking (one row each)"], ["summary", "Summary & breakdowns"], ["guests", "Guests and spend"], ["food", "Food & extras sold"]].map(([k, l]) => (
              <a key={k} href={`/admin/reports/export?${q}&section=${k}`} className="rounded-lg px-3 py-2 text-sm text-ink no-underline hover:bg-sand">{l}</a>
            ))}
          </div>
        </details>
      </PageHeader>

      <section aria-label="Dates" className="card flex flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-2">
          {RANGE_PRESETS.filter(([k]) => k !== "custom").map(([k, l]) => (
            <a key={k} href={`/admin/reports?range=${k}`} aria-current={range === k ? "page" : undefined}
              className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold no-underline ${range === k ? "border-lake bg-lake text-white hover:text-white" : "border-line bg-white text-ink hover:border-lake"}`}>{l}</a>
          ))}
        </div>
        <form className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="range" value="custom" />
          <label className="label text-xs font-semibold text-ink-muted">From<input type="date" name="from" defaultValue={from} required className="input" /></label>
          <label className="label text-xs font-semibold text-ink-muted">To<input type="date" name="to" defaultValue={to} required className="input" /></label>
          <button className={range === "custom" ? "btn" : "btn-ghost"}>Show these dates</button>
        </form>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat tone="lake" label="Booked" value={tk(r.money.booked)} note={`${plural(r.counts.approved, "approved trip")}${r.money.pipeline ? ` · ${tk(r.money.pipeline)} waiting approval` : ""}`} />
        <Stat label="Received" value={tk(r.money.net)} note={`${pct(r.money.net, r.money.booked)} of booked${r.money.refunds ? ` · ${tk(r.money.refunds)} refunded` : ""}`} />
        <Stat label="Still to collect" value={tk(r.money.outstanding)} note={plural(r.owed.length, "booking")} href={r.owed.length ? "#owed" : undefined} />
        <Stat label="Cabin occupancy" value={`${r.occupancy.pct}%`} note={`${r.occupancy.cabinNights} of ${r.occupancy.capacity} cabin-nights${r.blockedDays ? ` · ${r.blockedDays} days closed` : ""}`} />
        <Stat label="Guests" value={r.guests.total} note={`${r.averages.groupSize} per booking · ${r.guests.repeat} repeat guests`} />
        <Stat label="Spend per guest" value={tk(r.averages.perGuest)} note={`${tk(r.averages.perBooking)} per booking`} />
        <Stat label="Food & extras" value={tk(extras)} note={`${pct(extras, r.money.booked)} of booked`} />
        <Stat label="Cancelled or no-show" value={`${r.counts.cancelRate}%`} note={`${r.counts.cancelled} cancelled · ${r.counts.noShow} no-show of ${r.counts.requests}`} />
      </div>

      <Card title="Last 12 months" action={
        <div className="flex gap-3.5 text-xs text-ink-2">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-lake" />Booked</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#E8C27E]" />Received</span>
        </div>
      }>
        <div role="img" aria-label="Booked and received money per month for the last 12 months" className="flex h-44 items-end gap-1.5 border-b border-line pb-1 sm:gap-3">
          {trend.map((m) => (
            <a key={m.month} href={`/admin/reports?range=custom&from=${m.month}-01&to=${m.month}-${new Date(Date.UTC(Number(m.month.slice(0, 4)), Number(m.month.slice(5)), 0)).getUTCDate()}`}
              title={`${MONTHS[Number(m.month.slice(5)) - 1]} ${m.month.slice(0, 4)}: booked ${tk(m.booked)}, received ${tk(m.collected)}, ${m.trips} trips, ${m.guests} guests`}
              className="flex h-full flex-1 items-end justify-center gap-0.5 no-underline">
              <div className="w-1/2 max-w-[18px] rounded-t bg-lake" style={{ height: `${(m.booked / trendMax) * 100}%`, minHeight: m.booked ? 2 : 0 }} />
              <div className="w-1/2 max-w-[18px] rounded-t bg-[#E8C27E]" style={{ height: `${(Math.max(0, m.collected) / trendMax) * 100}%`, minHeight: m.collected > 0 ? 2 : 0 }} />
            </a>
          ))}
        </div>
        <div className="mt-1.5 flex gap-1.5 text-center text-[10px] text-ink-muted sm:gap-3">
          {trend.map((m) => <span key={m.month} className="flex-1">{MONTHS[Number(m.month.slice(5)) - 1]}<span className="hidden sm:inline"> {m.month.slice(2, 4)}</span></span>)}
        </div>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-lake-dark">See the numbers</summary>
          <div className="mt-2"><Table head={["Month", "Trips", "Guests", "Booked", "Received", "Expenses", "Profit"]} right={[1, 2, 3, 4, 5, 6]}
            rows={trend.map((m) => [`${MONTHS[Number(m.month.slice(5)) - 1]} ${m.month.slice(0, 4)}`, m.trips, m.guests, tk(m.booked), tk(m.collected), tk(m.expenses), `${m.collected - m.expenses < 0 ? "− " : ""}${tk(Math.abs(m.collected - m.expenses))}`])} /></div>
        </details>
      </Card>

      {r.perNight && (
        <Card title="Cabins sold per night" action={
          <div className="flex flex-wrap gap-3.5 text-xs text-ink-2">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-lake" />Shared</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-lake-deep" />Full Boat</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[#E8C27E]" />Not yet approved</span>
          </div>
        }>
          <div role="img" aria-label="Cabins sold per night" className="flex h-40 items-end gap-[2px] border-b border-line pb-1">
            {r.perNight.map((n) => {
              const total = n.confirmed + n.pending;
              return (
                <div key={n.date} className="flex h-full flex-1 flex-col justify-end" title={`${fmtDate(n.date)}: ${total} cabins`}>
                  {n.pending > 0 && <div className="rounded-t bg-[#E8C27E]" style={{ height: `${(n.pending / Math.max(1, r.cabins)) * 100}%` }} />}
                  {n.confirmed > 0 && <div className={`${n.pending ? "" : "rounded-t"} ${n.full ? "bg-lake-deep" : "bg-lake"}`} style={{ height: `${(n.confirmed / Math.max(1, r.cabins)) * 100}%` }} />}
                  {total === 0 && <div className="h-0.5 rounded bg-hair" />}
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-[2px] text-center text-[10px] text-ink-muted">
            {r.perNight.map((n, i) => <span key={n.date} className="flex-1">{i === 0 || (i + 1) % 5 === 0 ? Number(n.date.slice(8)) : ""}</span>)}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card title="Where the money comes from">
          <Line label="Packages" value={tk(r.money.packages)} />
          <Line label="Food orders" value={tk(r.money.food)} />
          <Line label="Other extras" value={tk(r.money.charges)} />
          <Line strong label="Booked" value={tk(r.money.booked)} />
          <Line label="Received" value={tk(r.money.collected)} />
          <Line label="Refunded" value={r.money.refunds ? `− ${tk(r.money.refunds)}` : tk(0)} />
          <Line strong label="Still to collect" value={tk(r.money.outstanding)} />
          <p className="mt-2 text-xs text-ink-muted">Booked counts approved trips only. Food and extras count once they are ordered, even before check-out.</p>
        </Card>
        <Card title="How guests paid">
          <Bars tone="bg-[#E8C27E]" rows={Object.entries(r.money.byMethod).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: METHOD[k] ?? k, value: v, text: `${tk(v)} · ${pct(v, r.money.collected)}` }))} />
        </Card>
        <Card title="Booking requests">
          <Bars rows={Object.entries(r.counts.statusCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: STATUS[k]?.label ?? k, value: v, text: `${v} · ${pct(v, r.counts.requests)}` }))} />
          <p className="mt-3 text-xs text-ink-muted">Booked on average {r.averages.leadDays} days ahead.</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Profit" action={<a href={`/admin/expenses?${q}`} className="text-[13px] font-semibold">See expenses</a>}>
          <Line label="Received from guests" value={tk(r.money.net)} />
          <Line label="Expenses" value={r.expenses.total ? `− ${tk(r.expenses.total)}` : tk(0)} />
          <Line strong label="Profit" value={`${r.money.net - r.expenses.total < 0 ? "− " : ""}${tk(Math.abs(r.money.net - r.expenses.total))}`} />
          <p className="mt-2 text-xs text-ink-muted">Received counts payments for trips in these dates. Expenses count by the date they were paid ({plural(r.expenses.count, "expense")}).</p>
        </Card>
        <Card title="Expenses by head">
          <Bars tone="bg-[#C2703D]" rows={r.expenses.byHead.map(([k, v]) => ({ label: k, value: v, text: `${tk(v)} · ${pct(v, r.expenses.total)}` }))} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="By day of the week">
          <Table head={["Day", "Trips", "Guests", "Occupancy", "Booked"]} right={[1, 2, 3, 4]}
            rows={r.byWeekday.map((w) => [w.name, w.trips, w.guests, `${w.occupancy}%`, tk(w.value)])} />
        </Card>
        <Card title="Weekday vs Friday & holidays">
          <Bars rows={(["SUN_WED", "THU_SAT", "FRIDAY", "HOLIDAY"] as const).map((k) => { const g = r.byDayType.get(k); return { label: `${DAYTYPE_LABEL[k]} · ${plural(g?.count ?? 0, "trip")}, ${plural(g?.guests ?? 0, "guest")}`, value: g?.value ?? 0, text: tk(g?.value ?? 0) }; })} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="By package">
          <Table head={["Package", "Bookings", "Guests", "Booked", "Share"]} right={[1, 2, 3, 4]}
            rows={[...r.byPackage].map(([k, v]) => [PKG[k] ?? k, v.count, v.guests, tk(v.value), pct(v.value, r.money.booked)])} />
        </Card>
        <Card title="By source">
          <Table head={["Source", "Bookings", "Guests", "Booked", "Share"]} right={[1, 2, 3, 4]}
            rows={[...r.bySource].sort((a, b) => b[1].count - a[1].count).map(([k, v]) => [SOURCE_LABEL[k] ?? k, v.count, v.guests, tk(v.value), pct(v.count, r.counts.live)])} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Busiest days">
          <Table head={["Date", "Bookings", "Guests", "Cabins", "Booked"]} right={[1, 2, 3, 4]}
            rows={r.busiest.map((d) => [<a key={d.date} href={`/admin/calendar?month=${d.date.slice(0, 7)}&day=${d.date}`} className="text-ink no-underline hover:underline">{fmtDate(d.date)} {d.date.slice(0, 4)}</a>, d.trips, d.guests, `${d.cabins} of ${r.cabins}`, tk(d.value)])} />
        </Card>
        <Card title="Top guests" action={<span className="text-xs text-ink-muted">{r.guests.leads} lead guests · {r.guests.repeat} came before</span>}>
          <Table head={["Guest", "Trips", "Guests", "Spent"]} right={[1, 2, 3]}
            rows={r.guests.topGuests.map((g) => [<span key={g.id}><a href={`/admin/guests?q=${encodeURIComponent(g.mobile)}`} className="text-ink no-underline hover:underline">{g.name}</a>{g.ever > 1 && <span className="ml-1.5 rounded-full bg-leaf-soft px-2 py-0.5 text-[11px] font-semibold text-leaf-ink">{g.ever} trips ever</span>}</span>, g.trips, g.guests, tk(g.value)])} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Top food items">
          <Table head={["Item", "Sold", "Revenue"]} right={[1, 2]} empty="No food ordered in these dates."
            rows={r.topFood.slice(0, 12).map((f) => [<span key={f.name}>{f.name}{f.custom && <span className="ml-1.5 text-xs text-ink-muted">custom</span>}</span>, f.qty, tk(f.value)])} />
        </Card>
        <Card title="Other extras">
          <Bars tone="bg-lake-deep" rows={r.extraTypes.slice(0, 10).map(([k, v]) => ({ label: k, value: v, text: tk(v) }))} />
        </Card>
      </div>

      <section id="owed" className="card overflow-x-auto">
        <div className="flex items-baseline justify-between px-5 pb-1.5 pt-4">
          <h2 className="text-base font-semibold">Still to collect</h2>
          <span className="text-[13px] text-ink-muted">Soonest deadline first</span>
        </div>
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead><tr className="text-left text-xs text-ink-muted">
            <th className="border-b border-line px-5 py-2.5 font-semibold">Guest</th>
            <th className="border-b border-line px-2 py-2.5 font-semibold">Trip</th>
            <th className="border-b border-line px-2 py-2.5 font-semibold">Due by</th>
            <th className="border-b border-line px-2 py-2.5 text-right font-semibold">Paid</th>
            <th className="border-b border-line px-5 py-2.5 text-right font-semibold">Still due</th>
          </tr></thead>
          <tbody>
            {r.owed.map((b) => (
              <tr key={b.id}>
                <td className="border-b border-hair px-5 py-3 font-medium"><a href={`/admin/bookings/${b.id}`} className="text-ink no-underline hover:underline">{b.lead.name}</a></td>
                <td className="border-b border-hair px-2 py-3 text-ink-2">{fmtDate(b.date)} · {b.type === "FULL_BOAT" ? "Full Boat" : `${b.cabins} cabins`}</td>
                <td className="border-b border-hair px-2 py-3 text-ink-2">{fmtDateTime(b.paymentDueAt)}</td>
                <td className="tabnum border-b border-hair px-2 py-3 text-right text-ink-2">{tk(b.paid - b.refund)}</td>
                <td className="tabnum border-b border-hair px-5 py-3 text-right font-semibold">{tk(b.due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {r.owed.length === 0 && <Empty>Nothing left to collect for these dates.</Empty>}
      </section>
    </div>
  );
}
