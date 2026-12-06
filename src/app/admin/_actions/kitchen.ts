"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { RuleError } from "@/domain";
import { requireUser } from "@/server/auth/current-user";
import { can, isSuperAdmin } from "@/server/auth/permissions";
import * as k from "@/server/kitchen-service";
import { markRead, setSetting } from "@/server/staff-notify";
import { bool, dhakaLocal, fail, int, str, withParam } from "../_lib/form";

const safeBack = (v: string, fallback: string) => (/^\/admin(\/|$|\?)/.test(v) ? v : fallback);
const done = (back: string, msg: string): never => {
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", msg));
};

/** Order lines arrive as JSON from the order form: [{menuItemId, qty}] or [{name, unitPrice, qty}] for custom items. */
function readOrder(form: FormData) {
  let lines: k.OrderLineInput[] = [];
  try { lines = JSON.parse(str(form, "lines") || "[]"); } catch { throw new RuleError("BAD_FORM", "The order form was incomplete"); }
  const serve = str(form, "serveAt");
  return { lines, serveAt: serve ? dhakaLocal(serve) ?? null : null, note: str(form, "note") };
}

export async function saveFoodOrderAction(bookingId: string, form: FormData) {
  const u = await requireUser("FOOD_ORDER");
  const orderId = str(form, "orderId");
  const back = `/admin/bookings/${bookingId}/food${orderId ? `?order=${orderId}` : ""}`;
  try {
    const input = readOrder(form);
    if (orderId) await k.updateFoodOrder(orderId, u.id, input, isSuperAdmin(u));
    else await k.placeFoodOrder(bookingId, u.id, input, isSuperAdmin(u));
  } catch (e) { fail(back, e); }
  done(`/admin/bookings/${bookingId}`, orderId ? "Food order changed. The kitchen has been told." : "Food ordered. The kitchen has been told.");
}

export async function foodStatusAction(form: FormData) {
  const status = str(form, "status") as k.OrderStatus;
  const u = await requireUser(status === "CANCELLED" ? "FOOD_ORDER" : "KITCHEN");
  const back = safeBack(str(form, "back"), "/admin/kitchen");
  try {
    if (!k.ORDER_STATUS.includes(status)) throw new RuleError("BAD_STATUS", "Unknown status");
    await k.setFoodOrderStatus(str(form, "id"), status, u.id);
  } catch (e) { fail(back, e); }
  done(back, status === "SERVED" ? "Marked as served" : status === "PREPARING" ? "Marked as preparing" : "Order cancelled");
}

export async function menuItemAction(form: FormData) {
  const u = await requireUser("SETTINGS");
  const back = "/admin/settings/food-menu";
  try {
    await k.saveMenuItem({
      id: str(form, "id") || undefined, name: str(form, "name"), category: str(form, "category"),
      price: int(form, "price"), active: str(form, "id") ? bool(form, "active") : true,
      sort: str(form, "sort") ? int(form, "sort") : undefined,
    }, u.id);
  } catch (e) { fail(back, e); }
  done(back, "Menu saved");
}

export async function kitchenSmsAction(form: FormData) {
  await requireUser("SETTINGS");
  await setSetting("kitchenSms", bool(form, "on") ? "1" : "0");
  done("/admin/settings/food-menu", bool(form, "on") ? "Booking Managers will get an SMS for each food order" : "Kitchen SMS turned off");
}

export async function extraGuestsAction(bookingId: string, form: FormData) {
  const u = await requireUser("BOOKINGS_CREATE");
  const back = `/admin/bookings/${bookingId}`;
  try {
    await k.addExtraGuests(bookingId, u.id, { count: int(form, "count"), band: str(form, "band"), pricePerGuest: can(u, "VIEW_MONEY") ? int(form, "price") : 0 });
  } catch (e) { fail(back, e); }
  done(back, "Extra guests added");
}

/** Check-out screen: add an item (menu item for everyone; any name and price with money permission). */
export async function addExtraAction(bookingId: string, form: FormData) {
  const u = await requireUser("BOARDING");
  const back = safeBack(str(form, "back"), `/admin/bookings/${bookingId}/checkout`);
  try {
    const menuItemId = str(form, "menuItemId") || undefined;
    if (!menuItemId && !can(u, "VIEW_MONEY")) throw new RuleError("NO_PERMISSION", "Pick an item from the menu");
    await k.addExtraCharge(bookingId, u.id, { label: str(form, "label"), qty: int(form, "qty") || 1, unitPrice: int(form, "price"), menuItemId });
  } catch (e) { fail(back, e); }
  done(back, "Item added to the bill");
}

export async function updateExtraAction(form: FormData) {
  const u = await requireUser("BOARDING");
  const back = safeBack(str(form, "back"), "/admin");
  try {
    const kind = str(form, "kind") === "food" ? "food" : "charge";
    const price = can(u, "VIEW_MONEY") && str(form, "price") !== "" ? int(form, "price") : undefined;
    await k.updateExtra(kind, str(form, "id"), { qty: int(form, "qty"), unitPrice: price }, u.id);
  } catch (e) { fail(back, e); }
  done(back, "Bill updated");
}

export async function checkoutAction(bookingId: string, form: FormData) {
  const u = await requireUser("BOARDING");
  const back = `/admin/bookings/${bookingId}/checkout`;
  let due = 0;
  try {
    const amount = can(u, "PAYMENTS") ? int(form, "amount") : 0;
    due = (await k.finalizeCheckout(bookingId, u.id, {
      notes: str(form, "notes"),
      payment: amount > 0 ? { amount, method: str(form, "method") || "CASH", reference: str(form, "reference") } : undefined,
    })).due;
  } catch (e) { fail(back, e); }
  done(`/admin/bookings/${bookingId}`, due > 0 && can(u, "VIEW_MONEY") ? `Checked out. Tk ${due.toLocaleString("en-US")} is still due.` : "Checked out. Trip completed.");
}

export async function readNotificationsAction(form: FormData) {
  const u = await requireUser();
  await markRead(u.id, str(form, "id") || undefined);
  const back = safeBack(str(form, "back"), "/admin/notifications");
  revalidatePath("/admin", "layout");
  redirect(back);
}
