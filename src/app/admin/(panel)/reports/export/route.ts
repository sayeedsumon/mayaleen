import { getCurrentUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { DAYTYPE_LABEL, SOURCE_LABEL } from "@/lib/format";
import { STATUS } from "@/components/ui";
import { buildReport, monthlyTrend, resolveRange } from "@/server/reports-service";

const esc = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formulas
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(esc).join(",")).join("\r\n");
const PKG: Record<string, string> = { SHARED: "Shared cabins", FULL_BOAT: "Full Boat" };
const METHOD: Record<string, string> = { BANK: "Bank transfer", CASH: "Cash", BKASH: "bKash", NAGAD: "Nagad" };

/**
 * Report downloads as CSV with a UTF-8 marker, so Excel opens them directly (Bangla names included).
 * ?section=bookings | summary | guests | food
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "REPORTS")) return new Response("Unauthorized", { status: 401 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { from, to } = resolveRange(sp);
  const r = await buildReport(from, to);
  const section = ["summary", "guests", "food"].includes(sp.section) ? sp.section : "bookings";
  let body: string;

  if (section === "bookings") {
    body = csv([
      ["Reference", "Trip date", "Weekday", "Day type", "Package", "Status", "Source", "Lead guest", "Mobile", "Guests", "Cabins",
        "Package (Tk)", "Food (Tk)", "Other extras (Tk)", "Trip value (Tk)", "Paid (Tk)", "Refunded (Tk)", "Still due (Tk)", "Paid by", "Booked on", "Days booked ahead"],
      ...r.rows.map((x) => [x.reference, x.date, x.weekday, DAYTYPE_LABEL[x.dayType], PKG[x.type], STATUS[x.status]?.label ?? x.status, SOURCE_LABEL[x.source] ?? x.source,
        x.lead.name, x.lead.mobile, x.guests, x.cabins, x.packageTotal, x.food, x.charges, x.value, x.paid, x.refund, x.due,
        x.methods.map((m) => METHOD[m] ?? m).join(" + "), x.createdAt.toISOString().slice(0, 10), x.leadDays]),
    ]);
  } else if (section === "guests") {
    const rows = r.guests.all.map((g) => [g.name, g.mobile, g.trips, g.guests, g.value, g.ever, r.rows.filter((x) => x.live && x.lead.id === g.id).map((x) => x.date).join(" ")]);
    body = csv([["Lead guest", "Mobile", "Trips", "Guests", "Spent (Tk)", "Trips ever", "Trip dates"], ...rows]);
  } else if (section === "food") {
    body = csv([["Item", "Quantity", "Revenue (Tk)", "Custom item"], ...r.topFood.map((f) => [f.name, f.qty, f.value, f.custom ? "Yes" : ""]),
      [], ["Other extras", "", "Revenue (Tk)"], ...r.extraTypes.map(([k, v]) => [k, "", v])]);
  } else {
    const trend = await monthlyTrend(to);
    body = csv([
      ["Mayaleen report", `${from} to ${to}`],
      [],
      ["Money", "Tk"],
      ["Booked (approved trips)", r.money.booked], ["  Packages", r.money.packages], ["  Food", r.money.food], ["  Other extras", r.money.charges],
      ["Collected", r.money.collected], ["Refunded", r.money.refunds], ["Net received", r.money.net], ["Still due", r.money.outstanding], ["Waiting for approval", r.money.pipeline],
      ...Object.entries(r.money.byMethod).map(([k, v]) => [`Paid by ${METHOD[k] ?? k}`, v]),
      ["Expenses", r.expenses.total], ["Profit (net received − expenses)", r.money.net - r.expenses.total],
      ...r.expenses.byHead.map(([k, v]) => [`  Expense: ${k}`, v]),
      [],
      ["Bookings", "Count"],
      ["Requests", r.counts.requests], ["Approved", r.counts.approved], ["Waiting for approval", r.counts.pending], ["Cancelled", r.counts.cancelled],
      ["No-show", r.counts.noShow], ["Rejected", r.counts.rejected], ["Expired", r.counts.expired], ["Cancelled or no-show %", r.counts.cancelRate],
      [],
      ["Occupancy", ""],
      ["Cabin-nights sold", r.occupancy.cabinNights], ["Cabin-nights available", r.occupancy.capacity], ["Occupancy %", r.occupancy.pct], ["Days with trips", r.occupancy.tripDays],
      ["Guests", r.guests.total], ["Average group size", r.averages.groupSize], ["Average spend per guest (Tk)", r.averages.perGuest], ["Average booking (Tk)", r.averages.perBooking], ["Days booked ahead (average)", r.averages.leadDays],
      ["Lead guests", r.guests.leads], ["Repeat guests", r.guests.repeat],
      [],
      ["By package", "Bookings", "Guests", "Booked (Tk)"], ...[...r.byPackage].map(([k, v]) => [PKG[k] ?? k, v.count, v.guests, v.value]),
      [],
      ["By source", "Bookings", "Guests", "Booked (Tk)"], ...[...r.bySource].map(([k, v]) => [SOURCE_LABEL[k] ?? k, v.count, v.guests, v.value]),
      [],
      ["By day type", "Bookings", "Guests", "Booked (Tk)"], ...[...r.byDayType].map(([k, v]) => [DAYTYPE_LABEL[k] ?? k, v.count, v.guests, v.value]),
      [],
      ["By weekday", "Trips", "Guests", "Occupancy %", "Booked (Tk)"], ...r.byWeekday.map((w) => [w.name, w.trips, w.guests, w.occupancy, w.value]),
      [],
      ["Month", "Trips", "Guests", "Booked (Tk)", "Collected (Tk)", "Expenses (Tk)", "Profit (Tk)"], ...trend.map((m) => [m.month, m.trips, m.guests, m.booked, m.collected, m.expenses, m.collected - m.expenses]),
    ]);
  }
  const name = `mayaleen-${section}-${from}-to-${to}.csv`;
  return new Response("﻿" + body, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" },
  });
}
