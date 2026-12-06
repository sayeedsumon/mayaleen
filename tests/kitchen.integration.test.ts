import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createBooking } from "@/server/booking-service";
import * as k from "@/server/kitchen-service";
import * as wf from "@/server/workflow-service";
import { resetBookings } from "./helpers";

const NOW = new Date("2026-12-01T06:00:00Z");
const lead = { name: "Rafi", mobile: "01712345678", nid: "1990000000001" };
const adults = (n: number) => [{ band: "Adult", count: n }];
let owner: { id: string }, regular: { id: string }, manager: { id: string };
let bbq: { id: string }, tea: { id: string };

/** A full-boat booking that is paid in full (confirmed) for 8 Dec. */
async function confirmed() {
  const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-08", channel: "ONLINE", lead, guests: adults(8), foodGuests: [], now: NOW });
  await wf.approveBooking(b.id, owner.id, { paymentOption: "FULL", now: NOW });
  await wf.recordManualPayment(b.id, { amount: 55000 }, owner.id, NOW);
  return b;
}

beforeEach(async () => {
  await resetBookings();
  await prisma.notification.deleteMany();
  await prisma.menuItem.deleteMany();
  await prisma.user.deleteMany({ where: { mobile: { startsWith: "0196" } } });
  owner = await prisma.user.findFirstOrThrow({ where: { adminRole: { key: "SUPER_ADMIN" } } });
  regular = await prisma.user.create({ data: { name: "Rina Regular", mobile: "01960000001", roleId: "role_admin", pwHash: "x" } });
  manager = await prisma.user.create({ data: { name: "Mamun Manager", mobile: "01960000002", roleId: "role_manager", pwHash: "x" } });
  bbq = await k.saveMenuItem({ name: "Chicken BBQ", category: "BBQ", price: 450, active: true }, owner.id);
  tea = await k.saveMenuItem({ name: "Tea", category: "Drinks", price: 30, active: true }, owner.id);
});

describe("food orders", () => {
  it("only after the booking is confirmed; uses menu prices; custom items for Super Admin only", async () => {
    const pending = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-09", channel: "ONLINE", lead: { ...lead, mobile: "01712345679" }, guests: adults(4), foodGuests: [], now: NOW });
    await expect(k.placeFoodOrder(pending.id, regular.id, { lines: [{ menuItemId: tea.id, qty: 1 }] })).rejects.toMatchObject({ code: "BAD_STATE" });
    const b = await confirmed();
    await expect(k.placeFoodOrder(b.id, regular.id, { lines: [{ name: "Lobster", unitPrice: 5, qty: 1 }] }, false)).rejects.toMatchObject({ code: "NO_PERMISSION" });
    const o = await k.placeFoodOrder(b.id, owner.id, { lines: [{ menuItemId: bbq.id, qty: 2, unitPrice: 1 }, { name: "Birthday cake", unitPrice: 1500, qty: 1 }] }, true);
    expect(o.lines.find((l) => l.name === "Chicken BBQ")!.unitPrice).toBe(450); // the menu price, not what the form sent
    expect(o.lines.find((l) => l.custom)!.unitPrice).toBe(1500);
  });

  it("tells the kitchen (Booking Manager) and not the person who ordered; served tells the orderers", async () => {
    const b = await confirmed();
    const o = await k.placeFoodOrder(b.id, regular.id, { lines: [{ menuItemId: tea.id, qty: 4 }], note: "rooftop" });
    const mgr = await prisma.notification.findMany({ where: { userId: manager.id } });
    expect(mgr.some((n) => n.kind === "FOOD_ORDER" && n.body.includes("4 × Tea"))).toBe(true);
    expect(await prisma.notification.count({ where: { userId: regular.id, kind: "FOOD_ORDER" } })).toBe(0);
    await k.setFoodOrderStatus(o.id, "SERVED", manager.id);
    expect(await prisma.notification.count({ where: { userId: regular.id, kind: "FOOD_SERVED" } })).toBe(1);
    expect((await prisma.foodOrder.findUniqueOrThrow({ where: { id: o.id } })).servedByName).toBe("Mamun Manager");
    await expect(k.updateFoodOrder(o.id, regular.id, { lines: [{ menuItemId: tea.id, qty: 1 }] })).rejects.toMatchObject({ code: "BAD_STATE" });
  });
});

describe("extras, extra guests and check-out", () => {
  it("adds any number of extra guests with a charge, and check-out puts extras on the final invoice", async () => {
    const b = await confirmed();
    await k.addExtraGuests(b.id, regular.id, { count: 12, band: "Adult", pricePerGuest: 2000 });
    expect(await prisma.bookingGuest.count({ where: { bookingId: b.id } })).toBe(20); // well over the 16-guest cap
    await wf.checkIn(b.id, manager.id, [{ name: "Rafi", nidOrPassport: "1990000000001" }], NOW);
    expect(await prisma.notification.count({ where: { userId: regular.id, kind: "CHECK_IN" } })).toBe(1);
    const o = await k.placeFoodOrder(b.id, regular.id, { lines: [{ menuItemId: bbq.id, qty: 2 }] });
    const x = await k.extrasFor(b.id);
    expect(x.total).toBe(12 * 2000 + 2 * 450);
    // at check-out the price of the BBQ is changed, one tea added, and the rest is paid in cash
    await k.updateExtra("food", o.lines[0].id, { qty: 2, unitPrice: 400 }, owner.id);
    await k.addExtraCharge(b.id, manager.id, { label: "", qty: 3, unitPrice: 0, menuItemId: tea.id });
    const extra = 12 * 2000 + 2 * 400 + 3 * 30;
    const r = await k.finalizeCheckout(b.id, owner.id, { notes: "All good", payment: { amount: extra, method: "CASH", reference: "" } }, NOW);
    expect(r.due).toBe(0);
    const bk = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: { invoices: { orderBy: { revision: "desc" }, include: { payments: true } }, lines: true } });
    expect(bk.status).toBe("COMPLETED");
    expect(bk.invoices[0].total).toBe(55000 + extra);
    expect(bk.lines.filter((l) => l.kind === "EXTRA").map((l) => l.description).sort()).toEqual(["Extra guest (Adult)", "Food: Chicken BBQ", "Tea"]);
    expect(bk.invoices.flatMap((i) => i.payments).find((p) => p.method === "CASH")!.amountReceived).toBe(extra);
  });
});
