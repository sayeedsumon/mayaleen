import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createBooking } from "@/server/booking-service";
import * as k from "@/server/kitchen-service";
import { buildReport, monthlyTrend, resolveRange } from "@/server/reports-service";
import * as wf from "@/server/workflow-service";
import { resetBookings } from "./helpers";

const NOW = new Date("2026-12-01T06:00:00Z");
const adults = (n: number) => [{ band: "Adult", count: n }];
let owner: { id: string };

beforeEach(async () => {
  await resetBookings();
  await prisma.menuItem.deleteMany();
  owner = await prisma.user.findFirstOrThrow({ where: { adminRole: { key: "SUPER_ADMIN" } } });
});

describe("report date ranges", () => {
  it("works out presets and custom dates", () => {
    expect(resolveRange({}, NOW)).toMatchObject({ range: "this-month", from: "2026-12-01", to: "2026-12-31" });
    expect(resolveRange({ range: "last-month" }, NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolveRange({ range: "last-3" }, NOW)).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(resolveRange({ range: "last-year" }, NOW)).toMatchObject({ from: "2025-01-01", to: "2025-12-31" });
    expect(resolveRange({ from: "2026-12-20", to: "2026-12-05" }, NOW)).toMatchObject({ range: "custom", from: "2026-12-05", to: "2026-12-20" });
    expect(resolveRange({ range: "custom", from: "bad" }, NOW)).toMatchObject({ range: "this-month" });
  });
});

describe("report numbers", () => {
  it("counts booked, received, food, methods, cancellations, guests and repeat guests", async () => {
    const lead = { name: "Rafi", mobile: "01712345678", nid: "1990000000001" };
    // Two paid Full Boat trips by the same guest (one paid cash, one bKash), one cancelled, one waiting approval.
    const a = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-08", channel: "ONLINE", lead, guests: adults(8), foodGuests: [], now: NOW });
    await wf.approveBooking(a.id, owner.id, { paymentOption: "FULL", now: NOW });
    await wf.recordManualPayment(a.id, { amount: 55000, method: "CASH" }, owner.id, NOW);
    const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-15", channel: "ONLINE", lead, guests: adults(4), foodGuests: [], now: NOW });
    await wf.approveBooking(b.id, owner.id, { paymentOption: "FULL", now: NOW });
    await wf.recordManualPayment(b.id, { amount: 20000, method: "BKASH" }, owner.id, NOW);
    const c = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-22", channel: "ONLINE", lead: { ...lead, mobile: "01712345670" }, guests: adults(2), foodGuests: [], now: NOW });
    await wf.cancelBooking(c.id, owner.id, "Changed plans");
    await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-29", channel: "ONLINE", lead: { ...lead, mobile: "01712345671" }, guests: adults(3), foodGuests: [], now: NOW });

    const tea = await k.saveMenuItem({ name: "Tea", category: "Drinks", price: 30, active: true }, owner.id);
    await k.placeFoodOrder(a.id, owner.id, { lines: [{ menuItemId: tea.id, qty: 10 }] });

    const r = await buildReport("2026-12-01", "2026-12-31");
    const inv = async (id: string) => (await prisma.invoice.findFirstOrThrow({ where: { bookingId: id }, orderBy: { revision: "desc" } })).total;
    const [ta, tb] = [await inv(a.id), await inv(b.id)];

    expect(r.counts).toMatchObject({ requests: 4, approved: 2, pending: 1, cancelled: 1, cancelRate: 25 });
    expect(r.money.food).toBe(300);
    expect(r.money.booked).toBe(ta + tb + 300);
    expect(r.money.collected).toBe(75000);
    expect(r.money.byMethod).toEqual({ CASH: 55000, BKASH: 20000 });
    expect(r.money.outstanding).toBe(ta + tb + 300 - 75000);
    expect(r.money.pipeline).toBeGreaterThan(0);
    expect(r.guests.total).toBe(15); // cancelled guests not counted
    expect(r.guests.repeat).toBe(1);
    expect(r.guests.topGuests[0]).toMatchObject({ name: "Rafi", trips: 2, ever: 2 });
    expect(r.topFood[0]).toMatchObject({ name: "Tea", qty: 10, value: 300 });
    expect(r.byPackage.get("FULL_BOAT")!.count).toBe(3);
    expect(r.busiest[0].guests).toBe(8);
    expect(r.perNight).toHaveLength(31);
    expect(r.occupancy.pct).toBeGreaterThan(0);

    const trend = await monthlyTrend("2026-12-31");
    expect(trend).toHaveLength(12);
    expect(trend[11]).toMatchObject({ month: "2026-12", trips: 3, collected: 75000, booked: ta + tb });
  });
});
