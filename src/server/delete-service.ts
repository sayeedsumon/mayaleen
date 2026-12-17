import { RuleError } from "@/domain";
import { actorName, clean, writeAudit } from "./audit";
import { prisma } from "./db";

/**
 * Super Admin "delete anything": every delete first saves a full copy (DeletedRecord) and a
 * change-log entry, so the details can still be looked at afterwards.
 */
export const DELETABLE = {
  Booking: { label: "Booking", after: "/admin/bookings" },
  Guest: { label: "Guest", after: "/admin/guests" },
  Payment: { label: "Payment", after: "/admin/payments" },
  Invoice: { label: "Invoice", after: "/admin/invoices" },
  User: { label: "Staff member", after: "/admin/settings/staff" },
  AdminRole: { label: "Admin type", after: "/admin/settings/admin-types" },
  Cabin: { label: "Cabin", after: "/admin/settings/cabins" },
  CabinType: { label: "Cabin type", after: "/admin/settings/cabins" },
  BankAccount: { label: "Bank account", after: "/admin/settings/bank" },
  Holiday: { label: "Holiday", after: "/admin/settings/rates" },
  DateBlock: { label: "Blocked date", after: "/admin/calendar" },
  SitePhoto: { label: "Website photo", after: "/admin/settings/photos" },
  MenuItem: { label: "Menu item", after: "/admin/settings/food-menu" },
  Expense: { label: "Expense", after: "/admin/expenses" },
  ExpenseHead: { label: "Expense head", after: "/admin/expenses" },
  FoodOrder: { label: "Food order", after: "/admin/kitchen" },
  GuestDocument: { label: "Guest NID upload", after: "/admin/bookings" },
} as const;
export type DeletableEntity = keyof typeof DELETABLE;
export const isDeletable = (e: string): e is DeletableEntity => e in DELETABLE;

const iso = (d: Date) => d.toISOString().slice(0, 10);

type Plan = { label: string; snapshot: unknown; run: () => Promise<unknown> };

async function plan(entity: DeletableEntity, id: string, actor: string): Promise<Plan> {
  switch (entity) {
    case "Booking": {
      const b = await prisma.booking.findUnique({
        where: { id },
        include: {
          leadGuest: true, guests: true, lines: true,
          nights: { include: { cabin: { select: { name: true } } } },
          invoices: { include: { payments: true }, orderBy: { revision: "asc" } },
          foodOrders: { include: { lines: true } }, extraCharges: true,
          documents: { select: { id: true, kind: true, mime: true, size: true, createdAt: true } },
        },
      });
      if (!b) throw new RuleError("NOT_FOUND", "Already deleted");
      const paymentIds = b.invoices.flatMap((i) => i.payments.map((p) => p.id));
      const messages = await prisma.message.findMany({ where: { bookingId: id }, select: { event: true, channel: true, to: true, status: true, createdAt: true } });
      const audit = await prisma.auditLog.findMany({ where: { entity: "Booking", entityId: id }, orderBy: { at: "asc" }, select: { action: true, actorName: true, at: true, reason: true } });
      return {
        label: `Booking ${b.reference} · ${b.leadGuest.name} · ${iso(b.tripDate)}`,
        snapshot: {
          ...b,
          accessToken: undefined,
          leadGuest: { id: b.leadGuest.id, name: b.leadGuest.name, mobile: b.leadGuest.mobile, email: b.leadGuest.email, nid: "[kept on the guest record]" },
          nights: b.nights.map((n) => ({ cabin: n.cabin.name, tripDate: iso(n.tripDate), guests: n.guests })),
          messages, history: audit,
        },
        run: () => prisma.$transaction([
          prisma.proofFile.deleteMany({ where: { paymentId: { in: paymentIds } } }),
          prisma.payment.deleteMany({ where: { id: { in: paymentIds } } }),
          prisma.invoice.deleteMany({ where: { bookingId: id } }),
          prisma.message.deleteMany({ where: { bookingId: id } }),
          prisma.booking.delete({ where: { id } }), // guests, cabin nights and price lines go with it
        ]),
      };
    }
    case "Guest": {
      const g = await prisma.guest.findUnique({ where: { id }, include: { bookings: { select: { reference: true } } } });
      if (!g) throw new RuleError("NOT_FOUND", "Already deleted");
      if (g.bookings.length) {
        throw new RuleError("IN_USE", `${g.name} has ${g.bookings.length} booking(s): ${g.bookings.map((b) => b.reference).join(", ")}. Delete those bookings first.`);
      }
      return {
        label: `Guest ${g.name} · ${g.mobile}`,
        snapshot: { ...g, nid: g.nid ? "[NID on file, not kept]" : null, nidHash: undefined },
        run: () => prisma.guest.delete({ where: { id } }),
      };
    }
    case "Payment": {
      const p = await prisma.payment.findUnique({ where: { id }, include: { invoice: { include: { booking: { select: { id: true, reference: true } } } } } });
      if (!p) throw new RuleError("NOT_FOUND", "Already deleted");
      const proof = await prisma.proofFile.findUnique({ where: { paymentId: id }, select: { mime: true, size: true } });
      return {
        label: `${p.isRefund ? "Refund" : "Payment"} Tk ${p.amountReceived ?? p.amountClaimed} · ${p.invoice.booking.reference}`,
        snapshot: { ...p, invoice: { number: p.invoice.number, revision: p.invoice.revision, bookingId: p.invoice.booking.id, booking: p.invoice.booking.reference }, screenshot: proof ? `${proof.mime}, ${proof.size} bytes (deleted)` : null },
        run: () => prisma.$transaction([
          prisma.proofFile.deleteMany({ where: { paymentId: id } }),
          prisma.payment.delete({ where: { id } }),
        ]),
      };
    }
    case "Invoice": {
      const i = await prisma.invoice.findUnique({ where: { id }, include: { payments: { select: { id: true } }, booking: { select: { reference: true } } } });
      if (!i) throw new RuleError("NOT_FOUND", "Already deleted");
      if (i.payments.length) throw new RuleError("IN_USE", `Invoice ${i.number} has ${i.payments.length} payment(s). Delete those first.`);
      return { label: `Invoice ${i.number} rev ${i.revision} · ${i.booking.reference}`, snapshot: i, run: () => prisma.invoice.delete({ where: { id } }) };
    }
    case "User": {
      const u = await prisma.user.findUnique({ where: { id }, include: { adminRole: true } });
      if (!u) throw new RuleError("NOT_FOUND", "Already deleted");
      if (u.id === actor) throw new RuleError("SELF", "You cannot delete yourself");
      if (u.adminRole.key === "SUPER_ADMIN") {
        const others = await prisma.user.count({ where: { adminRole: { key: "SUPER_ADMIN" }, active: true, id: { not: id } } });
        if (others === 0) throw new RuleError("LAST_ADMIN", "Keep at least one active Super Admin");
      }
      return {
        label: `Staff ${u.name} · ${u.adminRole.name}`,
        snapshot: { id: u.id, name: u.name, mobile: u.mobile, email: u.email, adminType: u.adminRole.name, active: u.active, twoFaOn: u.twoFaOn, createdAt: u.createdAt },
        run: () => prisma.$transaction([prisma.loginAttempt.deleteMany({ where: { key: u.mobile } }), prisma.user.delete({ where: { id } })]),
      };
    }
    case "AdminRole": {
      const r = await prisma.adminRole.findUnique({ where: { id }, include: { users: { select: { name: true } } } });
      if (!r) throw new RuleError("NOT_FOUND", "Already deleted");
      if (r.key === "SUPER_ADMIN") throw new RuleError("LOCKED", "Super Admin cannot be deleted");
      if (r.users.length) throw new RuleError("IN_USE", `${r.users.length} staff use this type (${r.users.map((u) => u.name).join(", ")}). Give them another type first.`);
      return { label: `Admin type ${r.name}`, snapshot: r, run: () => prisma.adminRole.delete({ where: { id } }) };
    }
    case "Cabin": {
      const c = await prisma.cabin.findUnique({ where: { id }, include: { cabinType: true, _count: { select: { nights: true } } } });
      if (!c) throw new RuleError("NOT_FOUND", "Already deleted");
      if (c._count.nights) throw new RuleError("IN_USE", `${c.name} has ${c._count.nights} booked night(s) in its history. Switch it off instead, so old bookings stay correct.`);
      return { label: `Cabin ${c.name}`, snapshot: { ...c, cabinType: c.cabinType.name }, run: () => prisma.cabin.delete({ where: { id } }) };
    }
    case "CabinType": {
      const t = await prisma.cabinType.findUnique({ where: { id }, include: { cabins: { select: { name: true } } } });
      if (!t) throw new RuleError("NOT_FOUND", "Already deleted");
      if (t.cabins.length) throw new RuleError("IN_USE", `Cabins use this type: ${t.cabins.map((c) => c.name).join(", ")}. Change or delete them first.`);
      return { label: `Cabin type ${t.name}`, snapshot: t, run: () => prisma.cabinType.delete({ where: { id } }) };
    }
    case "BankAccount": {
      const a = await prisma.bankAccount.findUnique({ where: { id } });
      if (!a) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Bank account ${a.bank} ${a.accountNo}`, snapshot: a, run: () => prisma.bankAccount.delete({ where: { id } }) };
    }
    case "Holiday": {
      const h = await prisma.holiday.findUnique({ where: { id } });
      if (!h) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Holiday ${h.name} · ${iso(h.date)}`, snapshot: h, run: () => prisma.holiday.delete({ where: { id } }) };
    }
    case "DateBlock": {
      const d = await prisma.dateBlock.findUnique({ where: { id } });
      if (!d) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Blocked date ${iso(d.tripDate)}`, snapshot: d, run: () => prisma.dateBlock.delete({ where: { id } }) };
    }
    case "MenuItem": {
      const m = await prisma.menuItem.findUnique({ where: { id } });
      if (!m) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Menu item ${m.name} (Tk ${m.price})`, snapshot: m, run: () => prisma.menuItem.delete({ where: { id } }) };
    }
    case "Expense": {
      const x = await prisma.expense.findUnique({ where: { id }, include: { head: { select: { name: true } } } });
      if (!x) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Expense ${x.head.name} · Tk ${x.amount} · ${iso(x.date)}`, snapshot: { ...x, date: iso(x.date) }, run: () => prisma.expense.delete({ where: { id } }) };
    }
    case "ExpenseHead": {
      const h = await prisma.expenseHead.findUnique({ where: { id }, include: { _count: { select: { expenses: true } } } });
      if (!h) throw new RuleError("NOT_FOUND", "Already deleted");
      if (h._count.expenses > 0) throw new RuleError("HEAD_IN_USE", `“${h.name}” has ${h._count.expenses} expenses. Hide it instead, so old expenses keep their head.`);
      return { label: `Expense head ${h.name}`, snapshot: h, run: () => prisma.expenseHead.delete({ where: { id } }) };
    }
    case "FoodOrder": {
      const o = await prisma.foodOrder.findUnique({ where: { id }, include: { lines: true, booking: { select: { reference: true } } } });
      if (!o) throw new RuleError("NOT_FOUND", "Already deleted");
      return {
        label: `Food order for ${o.booking.reference} · ${o.lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}`,
        snapshot: o, run: () => prisma.foodOrder.delete({ where: { id } }),
      };
    }
    case "GuestDocument": {
      const d = await prisma.guestDocument.findUnique({ where: { id }, select: { id: true, kind: true, mime: true, size: true, createdAt: true, booking: { select: { reference: true } } } });
      if (!d) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `${d.kind} upload for ${d.booking.reference}`, snapshot: { ...d, file: "deleted (personal data is not kept)" }, run: () => prisma.guestDocument.delete({ where: { id } }) };
    }
    case "SitePhoto": {
      const p = await prisma.sitePhoto.findUnique({ where: { id }, select: { id: true, place: true, alt: true, mime: true, width: true, height: true, size: true, createdAt: true } });
      if (!p) throw new RuleError("NOT_FOUND", "Already deleted");
      return { label: `Website photo (${p.place})`, snapshot: { ...p, file: "image deleted" }, run: () => prisma.sitePhoto.delete({ where: { id } }) };
    }
  }
}

/** Deletes one thing after saving a full copy and a change-log entry. Returns what was deleted. */
export async function deleteRecord(entity: DeletableEntity, id: string, actor: string, reason?: string) {
  const p = await plan(entity, id, actor);
  const who = await actorName(prisma, actor);
  const snapshot = clean(p.snapshot) as object;
  await p.run();
  const rec = await prisma.deletedRecord.create({
    data: { entity, entityId: id, label: p.label, snapshot, reason: reason?.trim() || null, deletedBy: actor, deletedByName: who },
  });
  await writeAudit(prisma, { entity, entityId: id, action: "DELETED", actor, before: { label: p.label, deletedRecord: rec.id }, reason });
  return rec;
}
