import { RuleError } from "@/domain";
import { actorName, writeAudit } from "./audit";
import { prisma } from "./db";
import { notifyStaff } from "./staff-notify";
import * as wf from "./workflow-service";

/** Food can be ordered once a booking is confirmed, and while the guests are on board. */
export const ORDERABLE = ["CONFIRMED_PAID", "CONFIRMED_BALANCE_DUE", "CHECKED_IN"];
const CLOSED = ["REJECTED", "EXPIRED", "CANCELLED", "NO_SHOW", "COMPLETED"];
export const ORDER_STATUS = ["NEW", "PREPARING", "SERVED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
export const PAYMENT_METHODS = [["CASH", "Cash"], ["BKASH", "bKash"], ["NAGAD", "Nagad"], ["BANK", "Bank transfer"]] as const;

const int = (n: unknown) => Math.round(Number(n));
const iso = (d: Date) => d.toISOString().slice(0, 10);

// ---------- Food menu ----------

export async function saveMenuItem(input: { id?: string; name: string; category: string; price: number; active: boolean; sort?: number }, actor: string) {
  const name = input.name.trim();
  if (!name) throw new RuleError("ITEM_NAME", "Give the item a name");
  if (!Number.isInteger(input.price) || input.price < 0) throw new RuleError("BAD_PRICE", "Price must be 0 or more");
  const data = { name, category: input.category.trim() || "Food", price: input.price, active: input.active, ...(input.sort !== undefined && { sort: input.sort }) };
  const before = input.id ? await prisma.menuItem.findUnique({ where: { id: input.id } }) : null;
  const item = input.id ? await prisma.menuItem.update({ where: { id: input.id }, data }) : await prisma.menuItem.create({ data });
  await writeAudit(prisma, { entity: "MenuItem", entityId: item.id, action: input.id ? "MENU_ITEM_UPDATED" : "MENU_ITEM_ADDED", actor, before, after: data });
  return item;
}

// ---------- Food orders ----------

export interface OrderLineInput { menuItemId?: string; name?: string; qty: number; unitPrice?: number }

/** Menu lines take the menu's current price; custom lines (Super Admin only) give their own name and price. */
async function buildLines(lines: OrderLineInput[], allowCustom: boolean, existingCustom: { name: string; unitPrice: number }[] = []) {
  const wanted = lines.filter((l) => int(l.qty) > 0);
  if (!wanted.length) throw new RuleError("NO_ITEMS", "Add at least one item");
  const menu = await prisma.menuItem.findMany({ where: { id: { in: wanted.map((l) => l.menuItemId).filter(Boolean) as string[] } } });
  return wanted.map((l) => {
    const qty = int(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) throw new RuleError("BAD_QTY", "Quantities must be whole numbers");
    if (l.menuItemId) {
      const m = menu.find((x) => x.id === l.menuItemId);
      if (!m) throw new RuleError("NO_ITEM", "A menu item was removed. Reload the page.");
      return { menuItemId: m.id, name: m.name, qty, unitPrice: m.price, custom: false };
    }
    const name = (l.name ?? "").trim();
    const price = int(l.unitPrice);
    // Others may keep a custom item a Super Admin already added, unchanged.
    const kept = existingCustom.some((c) => c.name === name && c.unitPrice === price);
    if (!allowCustom && !kept) throw new RuleError("NO_PERMISSION", "Only a Super Admin can add custom items");
    if (!name) throw new RuleError("ITEM_NAME", "Give the custom item a name");
    if (!Number.isInteger(price) || price < 0) throw new RuleError("BAD_PRICE", "Give the custom item a price (0 or more)");
    return { menuItemId: null, name, qty, unitPrice: price, custom: true };
  });
}

const orderText = (o: { lines: { name: string; qty: number }[]; serveAt: Date | null; note: string | null }) =>
  `${o.lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}${o.serveAt ? ` · serve ${o.serveAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" })}` : ""}${o.note ? ` · ${o.note}` : ""}`;

async function bookingFor(bookingId: string) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { leadGuest: { select: { name: true } }, nights: { include: { cabin: { select: { name: true } } } } } });
  if (!b) throw new RuleError("NOT_FOUND", "Booking not found");
  return b;
}
const where = (b: Awaited<ReturnType<typeof bookingFor>>) => `${b.reference} · ${b.leadGuest.name} · ${b.type === "FULL_BOAT" ? "Full Boat" : b.nights.map((n) => n.cabin.name).join(", ")}`;

export async function placeFoodOrder(bookingId: string, actor: string, input: { lines: OrderLineInput[]; serveAt?: Date | null; note?: string }, allowCustom = false) {
  const b = await bookingFor(bookingId);
  if (!ORDERABLE.includes(b.status)) throw new RuleError("BAD_STATE", "Food can be ordered once the booking is confirmed, or while guests are on board");
  const lines = await buildLines(input.lines, allowCustom);
  const order = await prisma.foodOrder.create({
    data: { bookingId, serveAt: input.serveAt ?? null, note: input.note?.trim() || null, createdBy: actor, createdByName: await actorName(prisma, actor), lines: { create: lines } },
    include: { lines: true },
  });
  await writeAudit(prisma, { entity: "Booking", entityId: bookingId, action: "FOOD_ORDERED", actor, after: { order: order.id, items: orderText(order), total: lines.reduce((n, l) => n + l.qty * l.unitPrice, 0) } });
  await notifyStaff({
    caps: ["KITCHEN"], kind: "FOOD_ORDER", except: actor, link: "/admin/kitchen",
    title: `New food order · ${where(b)}`, body: orderText(order), kitchenSms: `Mayaleen kitchen: new order for ${where(b)}: ${orderText(order)}`,
  });
  return order;
}

export async function updateFoodOrder(orderId: string, actor: string, input: { lines: OrderLineInput[]; serveAt?: Date | null; note?: string }, allowCustom = false) {
  const before = await prisma.foodOrder.findUnique({ where: { id: orderId }, include: { lines: true } });
  if (!before) throw new RuleError("NOT_FOUND", "Order not found");
  if (!["NEW", "PREPARING"].includes(before.status)) throw new RuleError("BAD_STATE", "This order is already served or cancelled. Place a new order instead.");
  const lines = await buildLines(input.lines, allowCustom, before.lines.filter((l) => l.custom));
  const order = await prisma.$transaction(async (tx) => {
    await tx.foodOrderLine.deleteMany({ where: { orderId } });
    return tx.foodOrder.update({
      where: { id: orderId },
      data: { serveAt: input.serveAt ?? null, note: input.note?.trim() || null, lines: { create: lines } },
      include: { lines: true },
    });
  });
  const b = await bookingFor(order.bookingId);
  await writeAudit(prisma, { entity: "Booking", entityId: order.bookingId, action: "FOOD_ORDER_CHANGED", actor, before: { items: orderText(before) }, after: { items: orderText(order) } });
  await notifyStaff({
    caps: ["KITCHEN"], kind: "FOOD_ORDER", except: actor, link: "/admin/kitchen",
    title: `Food order changed · ${where(b)}`, body: orderText(order), kitchenSms: `Mayaleen kitchen: order CHANGED for ${where(b)}: ${orderText(order)}`,
  });
  return order;
}

/** PREPARING / SERVED come from the kitchen; CANCELLED from whoever can order food. */
export async function setFoodOrderStatus(orderId: string, status: OrderStatus, actor: string) {
  const o = await prisma.foodOrder.findUnique({ where: { id: orderId }, include: { lines: true } });
  if (!o) throw new RuleError("NOT_FOUND", "Order not found");
  if (o.status === "CANCELLED" || (o.status === "SERVED" && status !== "SERVED")) throw new RuleError("BAD_STATE", "This order is closed");
  const who = await actorName(prisma, actor);
  await prisma.foodOrder.update({
    where: { id: orderId },
    data: { status, ...(status === "SERVED" && { servedAt: new Date(), servedByName: who }) },
  });
  await writeAudit(prisma, { entity: "Booking", entityId: o.bookingId, action: `FOOD_${status}`, actor, before: { status: o.status }, after: { status, items: orderText(o) } });
  const b = await bookingFor(o.bookingId);
  if (status === "SERVED") {
    await notifyStaff({ caps: ["FOOD_ORDER"], kind: "FOOD_SERVED", except: actor, link: `/admin/bookings/${o.bookingId}`, title: `Food served · ${where(b)}`, body: orderText(o) });
  } else if (status === "CANCELLED") {
    await notifyStaff({ caps: ["KITCHEN"], kind: "FOOD_ORDER", except: actor, link: "/admin/kitchen", title: `Food order cancelled · ${where(b)}`, body: orderText(o), kitchenSms: `Mayaleen kitchen: order CANCELLED for ${where(b)}: ${orderText(o)}` });
  }
}

/** Plain text of every food order on a booking, for sending on WhatsApp. */
export async function foodSummaryText(bookingId: string) {
  const b = await bookingFor(bookingId);
  const orders = await prisma.foodOrder.findMany({ where: { bookingId, status: { not: "CANCELLED" } }, include: { lines: true }, orderBy: { createdAt: "asc" } });
  const lines = orders.map((o, i) => `${i + 1}. ${orderText(o)} [${o.status.toLowerCase()}]`);
  return `Mayaleen food update\n${where(b)} · ${iso(b.tripDate)}\n${lines.join("\n") || "No food orders."}`;
}

// ---------- Extras on the bill ----------

export async function addExtraGuests(bookingId: string, actor: string, input: { count: number; band: string; pricePerGuest: number }) {
  const b = await bookingFor(bookingId);
  if (CLOSED.includes(b.status)) throw new RuleError("BAD_STATE", "This booking is closed");
  const count = int(input.count), price = int(input.pricePerGuest);
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new RuleError("BAD_QTY", "Add between 1 and 100 guests");
  if (!Number.isInteger(price) || price < 0) throw new RuleError("BAD_PRICE", "Price must be 0 or more");
  const band = await prisma.ageBand.findFirst({ where: { name: input.band } });
  if (!band) throw new RuleError("BAD_BAND", "Choose an age group");
  const who = await actorName(prisma, actor);
  await prisma.$transaction([
    prisma.bookingGuest.createMany({ data: Array.from({ length: count }, () => ({ bookingId, ageBandName: band.name, ageBandId: band.id })) }),
    ...(price > 0 ? [prisma.extraCharge.create({ data: { bookingId, kind: "EXTRA_GUEST", label: `Extra guest (${band.name})`, qty: count, unitPrice: price, createdBy: actor, createdByName: who } })] : []),
  ]);
  await writeAudit(prisma, { entity: "Booking", entityId: bookingId, action: "EXTRA_GUESTS_ADDED", actor, after: { count, band: band.name, pricePerGuest: price } });
  await notifyStaff({ caps: ["BOARDING"], kind: "EXTRA_GUESTS", except: actor, link: `/admin/bookings/${bookingId}`, title: `${count} extra guest${count > 1 ? "s" : ""} added · ${where(b)}`, body: `${band.name}. Now ${(await prisma.bookingGuest.count({ where: { bookingId } }))} guests.` });
}

export async function addExtraCharge(bookingId: string, actor: string, input: { label: string; qty: number; unitPrice: number; menuItemId?: string }) {
  const b = await bookingFor(bookingId);
  if (CLOSED.includes(b.status)) throw new RuleError("BAD_STATE", "This booking is closed");
  let label = input.label.trim(), price = int(input.unitPrice);
  if (input.menuItemId) {
    const m = await prisma.menuItem.findUnique({ where: { id: input.menuItemId } });
    if (!m) throw new RuleError("NO_ITEM", "Menu item not found");
    label = m.name; price = m.price;
  }
  const qty = int(input.qty);
  if (!label) throw new RuleError("ITEM_NAME", "Describe the item");
  if (!Number.isInteger(qty) || qty < 1) throw new RuleError("BAD_QTY", "Quantity must be at least 1");
  if (!Number.isInteger(price) || price < 0) throw new RuleError("BAD_PRICE", "Price must be 0 or more");
  const c = await prisma.extraCharge.create({ data: { bookingId, label, qty, unitPrice: price, createdBy: actor, createdByName: await actorName(prisma, actor) } });
  await writeAudit(prisma, { entity: "Booking", entityId: bookingId, action: "EXTRA_ADDED", actor, after: { label, qty, unitPrice: price } });
  return c;
}

/** Change the quantity or price of a food line or an extra charge (prices need money permission; checked by the caller). */
export async function updateExtra(kind: "food" | "charge", id: string, input: { qty: number; unitPrice?: number }, actor: string) {
  const qty = int(input.qty);
  if (!Number.isInteger(qty) || qty < 0) throw new RuleError("BAD_QTY", "Quantity must be 0 or more");
  const price = input.unitPrice === undefined ? undefined : int(input.unitPrice);
  if (price !== undefined && (!Number.isInteger(price) || price < 0)) throw new RuleError("BAD_PRICE", "Price must be 0 or more");
  if (kind === "food") {
    const l = await prisma.foodOrderLine.findUniqueOrThrow({ where: { id }, include: { order: true } });
    if (qty === 0) await prisma.foodOrderLine.delete({ where: { id } });
    else await prisma.foodOrderLine.update({ where: { id }, data: { qty, ...(price !== undefined && { unitPrice: price }) } });
    await writeAudit(prisma, { entity: "Booking", entityId: l.order.bookingId, action: "EXTRA_CHANGED", actor, before: { item: l.name, qty: l.qty, unitPrice: l.unitPrice }, after: { qty, unitPrice: price ?? l.unitPrice } });
    return l.order.bookingId;
  }
  const c = await prisma.extraCharge.findUniqueOrThrow({ where: { id } });
  if (qty === 0) await prisma.extraCharge.delete({ where: { id } });
  else await prisma.extraCharge.update({ where: { id }, data: { qty, ...(price !== undefined && { unitPrice: price }) } });
  await writeAudit(prisma, { entity: "Booking", entityId: c.bookingId, action: "EXTRA_CHANGED", actor, before: { item: c.label, qty: c.qty, unitPrice: c.unitPrice }, after: { qty, unitPrice: price ?? c.unitPrice } });
  return c.bookingId;
}

/** Everything added on top of the package: food orders (not cancelled) and extra charges. */
export async function extrasFor(bookingId: string) {
  const [orders, charges] = await Promise.all([
    prisma.foodOrder.findMany({ where: { bookingId }, include: { lines: true }, orderBy: { createdAt: "asc" } }),
    prisma.extraCharge.findMany({ where: { bookingId }, orderBy: { createdAt: "asc" } }),
  ]);
  const live = orders.filter((o) => o.status !== "CANCELLED");
  const foodTotal = live.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.qty * l.unitPrice, 0), 0);
  const chargesTotal = charges.reduce((n, c) => n + c.qty * c.unitPrice, 0);
  return { orders, charges, foodTotal, chargesTotal, total: foodTotal + chargesTotal };
}

/** The invoice lines for the extras (kind EXTRA). Same-name items at the same price are combined. */
export function extraInvoiceLines(x: Awaited<ReturnType<typeof extrasFor>>): wf.InvoiceLineInput[] {
  const map = new Map<string, wf.InvoiceLineInput>();
  const add = (description: string, qty: number, unitPrice: number) => {
    const k = `${description}|${unitPrice}`;
    const cur = map.get(k);
    if (cur) cur.qty += qty;
    else map.set(k, { kind: "EXTRA", description, qty, unitPrice });
  };
  for (const o of x.orders) if (o.status !== "CANCELLED") for (const l of o.lines) add(`Food: ${l.name}`, l.qty, l.unitPrice);
  for (const c of x.charges) add(c.label, c.qty, c.unitPrice);
  return [...map.values()].filter((l) => l.qty > 0);
}

/**
 * Check-out: puts the extras on the invoice (a new revision when they changed), records the final
 * payment if one is given, then completes the trip.
 */
export async function finalizeCheckout(
  bookingId: string, actor: string,
  input: { notes?: string; payment?: { amount: number; method: string; reference?: string } },
  now = new Date(),
) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { lines: true, invoices: { orderBy: { revision: "desc" }, take: 1 } } });
  if (!b) throw new RuleError("NOT_FOUND", "Booking not found");
  if (b.status !== "CHECKED_IN") throw new RuleError("BAD_STATE", "Only guests who are checked in can be checked out");
  const extras = await extrasFor(bookingId);
  const base: wf.InvoiceLineInput[] = b.lines.filter((l) => l.kind !== "EXTRA")
    .map((l) => ({ kind: l.kind, description: l.description, qty: l.qty, unitPrice: Math.abs(l.unitPrice) }));
  const wanted = [...base, ...extraInvoiceLines(extras)];
  const key = (ls: { kind: string; description: string; qty: number; unitPrice: number }[]) =>
    JSON.stringify(ls.map((l) => [l.kind, l.description, l.qty, Math.abs(l.unitPrice)]).sort());
  if (key(wanted) !== key(b.lines)) {
    await wf.reviseInvoice(bookingId, { lines: wanted, paymentOption: b.paymentOption, note: "Extras added at check-out" }, actor, now);
  }
  const pay = input.payment;
  if (pay && int(pay.amount) > 0) {
    const inv = await prisma.invoice.findFirstOrThrow({ where: { bookingId }, orderBy: { revision: "desc" } });
    const amount = int(pay.amount);
    await prisma.payment.create({
      data: { invoiceId: inv.id, amountClaimed: amount, amountReceived: amount, txnId: pay.reference?.trim() || null, method: pay.method || "CASH", status: "VERIFIED", verifiedBy: actor, verifiedAt: now },
    });
    await writeAudit(prisma, { entity: "Booking", entityId: bookingId, action: "CHECKOUT_PAYMENT", actor, after: { amount, method: pay.method } });
  }
  await wf.checkOut(bookingId, actor, input.notes, now);
  const inv = await prisma.invoice.findFirst({ where: { bookingId }, orderBy: { revision: "desc" } });
  const due = (inv?.total ?? 0) - (await wf.paidAmount(prisma, bookingId));
  const fresh = await bookingFor(bookingId);
  await notifyStaff({
    caps: ["BOOKINGS_APPROVE", "BOARDING"], kind: "CHECK_OUT", except: actor, link: `/admin/bookings/${bookingId}`,
    title: `Checked out · ${where(fresh)}`, body: due > 0 ? `Tk ${due.toLocaleString("en-US")} still due.` : "Paid in full.",
  });
  return { due };
}
