import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { writeAudit } from "@/server/audit";
import { createBooking } from "@/server/booking-service";
import { deleteRecord } from "@/server/delete-service";
import * as s from "@/server/settings-service";
import * as wf from "@/server/workflow-service";
import { resetBookings } from "./helpers";

const NOW = new Date("2026-12-01T06:00:00Z");
const lead = { name: "Rafi", mobile: "01712345678", nid: "1990000000001" };
const adults = (n: number) => [{ band: "Adult", count: n }];
let owner: { id: string; name: string };

beforeEach(async () => {
  await resetBookings();
  await prisma.message.deleteMany();
  await prisma.deletedRecord.deleteMany();
  await prisma.user.deleteMany({ where: { mobile: { startsWith: "0195" } } });
  await prisma.adminRole.deleteMany({ where: { key: null } });
  owner = await prisma.user.findFirstOrThrow({ where: { adminRole: { key: "SUPER_ADMIN" } } });
});

describe("change log names the person", () => {
  it("stores the staff member's name, and friendly names for system and guests", async () => {
    await writeAudit(prisma, { entity: "Cabin", entityId: "c1", action: "TEST", actor: owner.id, after: { pwHash: "secret", name: "x" } });
    await writeAudit(prisma, { entity: "Booking", entityId: "b1", action: "TEST", actor: "guest" });
    const rows = await prisma.auditLog.findMany({ where: { action: "TEST" }, orderBy: { at: "asc" } });
    expect(rows[0].actorName).toBe(owner.name);
    expect(rows[0].after).toEqual({ pwHash: "[hidden]", name: "x" });
    expect(rows[1].actorName).toBe("Guest (website)");
  });
  it("logs a booking with the name of the staff member who created it", async () => {
    const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-20", channel: "STAFF", lead, guests: adults(8), foodGuests: [], now: NOW, actorId: owner.id });
    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: b.id, action: "CREATED" } });
    expect(row.actorName).toBe(owner.name);
  });
});

describe("admin types", () => {
  it("Super Admin cannot be edited; custom types keep only real permissions", async () => {
    await expect(s.saveAdminRole({ id: "role_super", name: "Boss", description: "", capabilities: [] }, owner.id)).rejects.toMatchObject({ code: "LOCKED" });
    const r = await s.saveAdminRole({ name: "Accountant", description: "Money", capabilities: ["PAYMENTS", "REPORTS", "HACK"] }, owner.id);
    expect(r.capabilities.sort()).toEqual(["PAYMENTS", "REPORTS"]);
    await expect(s.saveAdminRole({ name: "accountant", description: "", capabilities: [] }, owner.id)).rejects.toMatchObject({ code: "DUPLICATE" });
  });
});

describe("delete anything, keep a copy", () => {
  it("deletes a booking with its invoices and payments, and keeps a full copy", async () => {
    const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-20", channel: "ONLINE", lead, guests: adults(8), foodGuests: adults(8), now: NOW });
    await wf.approveBooking(b.id, owner.id, { paymentOption: "FULL", now: NOW });
    await wf.recordManualPayment(b.id, { amount: 75000, txnId: "T1" }, owner.id, NOW);
    const rec = await deleteRecord("Booking", b.id, owner.id, "Test booking");
    expect(await prisma.booking.count({ where: { id: b.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { bookingId: b.id } })).toBe(0);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.cabinNight.count({ where: { bookingId: b.id } })).toBe(0);
    expect(rec.deletedByName).toBe(owner.name);
    const snap = rec.snapshot as { reference: string; invoices: { payments: { amountReceived: number }[] }[]; accessToken?: string };
    expect(snap.reference).toBe(b.reference);
    expect(snap.invoices[0].payments[0].amountReceived).toBe(75000);
    expect(snap.accessToken).toBeUndefined();
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: b.id, action: "DELETED" } });
    expect(log.reason).toBe("Test booking");
  });
  it("refuses to delete a guest who still has bookings", async () => {
    const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-12-20", channel: "ONLINE", lead, guests: adults(8), foodGuests: [], now: NOW });
    const g = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    await expect(deleteRecord("Guest", g.leadGuestId, owner.id)).rejects.toMatchObject({ code: "IN_USE" });
  });
  it("never deletes yourself or the last Super Admin, or Super Admin itself", async () => {
    await expect(deleteRecord("User", owner.id, owner.id)).rejects.toMatchObject({ code: "SELF" });
    const other = await prisma.user.create({ data: { name: "Temp", mobile: "01950000001", roleId: "role_manager", pwHash: "x" } });
    if ((await prisma.user.count({ where: { adminRole: { key: "SUPER_ADMIN" }, active: true } })) === 1) {
      await expect(deleteRecord("User", owner.id, other.id)).rejects.toMatchObject({ code: "LAST_ADMIN" });
    }
    await expect(deleteRecord("AdminRole", "role_super", owner.id)).rejects.toMatchObject({ code: "LOCKED" });
    const rec = await deleteRecord("User", other.id, owner.id);
    expect(rec.label).toContain("Temp");
  });
});

describe("past-date bookings", () => {
  it("records an earlier trip as completed, with its payment, and sends no messages", async () => {
    const b = await createBooking({
      type: "FULL_BOAT", tripDate: "2026-11-10", channel: "STAFF_PAST", source: "PHONE", lead, guests: adults(6), foodGuests: [], now: NOW, actorId: owner.id,
    });
    await wf.recordPastBooking(b.id, owner.id, { paid: 55000, reference: "receipt 12", method: "BKASH" }, NOW);
    const bk = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: { invoices: { include: { payments: true } } } });
    expect(bk.status).toBe("COMPLETED");
    expect(bk.checkedInAt!.toISOString()).toBe("2026-11-10T07:00:00.000Z");
    expect(bk.invoices[0].payments[0]).toMatchObject({ amountReceived: 55000, status: "VERIFIED", method: "BKASH" });
    expect(await prisma.message.count({ where: { bookingId: b.id } })).toBe(0);
  });
  it("invoice numbers are never reused after bookings are deleted", async () => {
    const mk = async (d: string, m: string) => {
      const x = await createBooking({ type: "FULL_BOAT", tripDate: d, channel: "STAFF_PAST", source: "PHONE", lead: { ...lead, mobile: m }, guests: adults(4), foodGuests: [], now: NOW, actorId: owner.id });
      await wf.recordPastBooking(x.id, owner.id, { paid: 0 }, NOW);
      return (await prisma.invoice.findFirstOrThrow({ where: { bookingId: x.id } })).number;
    };
    const n1 = await mk("2026-11-01", "01711111101");
    const n2 = await mk("2026-11-02", "01711111102");
    const n3 = await mk("2026-11-03", "01711111103");
    expect([n1, n2, n3]).toEqual(["INV-2026-0001", "INV-2026-0002", "INV-2026-0003"]);
    // Delete the first booking (and its invoice): counting would give 0003 again and clash. It must get 0004.
    for (const b of await prisma.booking.findMany({ where: { tripDate: new Date("2026-11-01") } })) await deleteRecord("Booking", b.id, owner.id, "test");
    expect(await mk("2026-11-04", "01711111104")).toBe("INV-2026-0004");
  });
  it("a past trip that fails to record leaves nothing behind", async () => {
    const b = await createBooking({ type: "FULL_BOAT", tripDate: "2026-11-12", channel: "STAFF_PAST", source: "PHONE", lead, guests: adults(4), foodGuests: [], now: NOW, actorId: owner.id });
    await wf.discardNewBooking(b.id);
    expect(await prisma.booking.count({ where: { id: b.id } })).toBe(0);
    expect(await prisma.cabinNight.count({ where: { tripDate: new Date("2026-11-12") } })).toBe(0);
  });
  it("normal staff bookings still refuse past dates", async () => {
    await expect(createBooking({ type: "FULL_BOAT", tripDate: "2026-11-10", channel: "STAFF", lead, guests: adults(6), foodGuests: [], now: NOW }))
      .rejects.toMatchObject({ code: "PAST_DATE" });
  });
});
