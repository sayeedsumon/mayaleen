import { notFound } from "next/navigation";
import { Banner, Card, Chip, Empty, Icon } from "@/components/ui";
import { fmtDateLong, fmtDateTime, tk, plural } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { PAYMENT_METHODS, extraInvoiceLines, extrasFor } from "@/server/kitchen-service";
import { bookingDetail } from "@/server/queries";
import { addExtraAction, checkoutAction, updateExtraAction } from "../../../../_actions/kitchen";

/**
 * Check-out: review the extras (edit quantity; price with money permission), add items, take the
 * final payment, then complete the trip. The final invoice includes everything.
 */
export default async function CheckoutPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser("BOARDING");
  const { id } = await params;
  const sp = await searchParams;
  const [b, x, menu] = await Promise.all([bookingDetail(id), extrasFor(id), prisma.menuItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { name: "asc" }] })]);
  if (!b) notFound();
  const money = can(user, "VIEW_MONEY");
  const pay = can(user, "PAYMENTS");
  const here = `/admin/bookings/${id}/checkout`;
  const packageTotal = b.lines.filter((l) => l.kind !== "EXTRA").reduce((n, l) => n + l.total, 0);
  const extraTotal = extraInvoiceLines(x).reduce((n, l) => n + l.qty * l.unitPrice, 0);
  const finalTotal = packageTotal + extraTotal;
  const due = Math.max(0, finalTotal - b.paid);
  const canCheckOut = b.status === "CHECKED_IN";

  const row = (kind: "food" | "charge", id: string, name: string, qty: number, unitPrice: number, meta: string) => (
    <form key={id} action={updateExtraAction} className="grid grid-cols-[minmax(0,1fr)_70px_auto] items-end gap-2 border-t border-hair py-2.5 sm:grid-cols-[minmax(0,1fr)_70px_110px_90px_auto]">
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={here} />
      <div className="min-w-0 self-center"><div className="text-sm font-semibold">{name}</div><div className="text-xs text-ink-muted">{meta}</div></div>
      <label className="label text-xs">Qty<input name="qty" inputMode="numeric" defaultValue={qty} className="input" /></label>
      {money && <label className="label hidden text-xs sm:flex">Price (Tk)<input name="price" inputMode="numeric" defaultValue={unitPrice} className="input" /></label>}
      {money && <div className="hidden self-center text-right text-sm font-semibold sm:block">{tk(qty * unitPrice)}</div>}
      <button className="btn-ghost btn-sm">Update</button>
    </form>
  );

  return (
    <div className="flex max-w-[960px] flex-col gap-5">
      <a href={`/admin/bookings/${id}`} className="flex items-center gap-1.5 text-[13px] font-medium no-underline"><Icon name="left" size={14} />Back to the booking</a>
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>
      <header>
        <div className="eyebrow">{b.reference} · {fmtDateLong(b.tripDate)} · {b.type === "FULL_BOAT" ? "Full Boat" : b.nights.map((n) => n.cabin.name).join(", ")} · {plural(b.guests.length, "guest")}</div>
        <h1 className="h1 mt-0.5">Check out · {b.leadGuest.name}</h1>
        {b.checkedInAt && <p className="mt-1 text-sm text-ink-2">Checked in {fmtDateTime(b.checkedInAt)}</p>}
      </header>
      {!canCheckOut && <Banner tone="warn">{b.status === "COMPLETED" ? "This trip is already checked out." : "Guests must be checked in before they can be checked out."}</Banner>}

      <Card title="Extras on this trip" action={money ? <span className="text-sm font-semibold">{tk(extraTotal)}</span> : undefined}>
        <p className="-mt-1 mb-2 text-xs text-ink-muted">Set a quantity to 0 to remove an item.{money ? " Prices can be changed here." : ""}</p>
        {x.orders.filter((o) => o.status !== "CANCELLED").flatMap((o) => o.lines.map((l) => row("food", l.id, l.name, l.qty, l.unitPrice, `Food order · ${o.status.toLowerCase()} · by ${o.createdByName}`)))}
        {x.charges.map((c) => row("charge", c.id, c.label, c.qty, c.unitPrice, `${c.kind === "EXTRA_GUEST" ? "Extra guests" : "Added"} by ${c.createdByName}`))}
        {x.orders.every((o) => o.status === "CANCELLED") && x.charges.length === 0 && <Empty>No extras yet.</Empty>}

        {canCheckOut && (
          <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
            <div className="text-sm font-semibold">Add an item</div>
            {menu.length > 0 && (
              <form action={addExtraAction.bind(null, id)} className="grid grid-cols-[minmax(0,1fr)_80px_auto] items-end gap-2">
                <input type="hidden" name="back" value={here} />
                <label className="label text-xs">From the menu<select name="menuItemId" className="input">{menu.map((m) => <option key={m.id} value={m.id}>{m.category} · {m.name}{money ? ` · ${tk(m.price)}` : ""}</option>)}</select></label>
                <label className="label text-xs">Qty<input name="qty" inputMode="numeric" defaultValue={1} className="input" /></label>
                <button className="btn-ghost">Add</button>
              </form>
            )}
            {money && (
              <form action={addExtraAction.bind(null, id)} className="grid grid-cols-[minmax(0,2fr)_80px_110px_auto] items-end gap-2">
                <input type="hidden" name="back" value={here} />
                <label className="label text-xs">Anything else<input name="label" required placeholder="e.g. Late check-out, broken glass" className="input" /></label>
                <label className="label text-xs">Qty<input name="qty" inputMode="numeric" defaultValue={1} className="input" /></label>
                <label className="label text-xs">Price (Tk)<input name="price" required inputMode="numeric" className="input" /></label>
                <button className="btn-ghost">Add</button>
              </form>
            )}
          </div>
        )}
      </Card>

      {canCheckOut && (
        <Card title="Finish">
          <form action={checkoutAction.bind(null, id)} className="flex flex-col gap-4">
            {money && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-sand px-4 py-3.5 text-sm sm:grid-cols-4">
                <div><div className="text-xs font-semibold text-ink-muted">Package</div><div className="tabnum">{tk(packageTotal)}</div></div>
                <div><div className="text-xs font-semibold text-ink-muted">Extras</div><div className="tabnum">{tk(extraTotal)}</div></div>
                <div><div className="text-xs font-semibold text-ink-muted">Paid so far</div><div className="tabnum">{tk(b.paid)}</div></div>
                <div><div className="text-xs font-semibold text-ink-muted">Still to pay</div><div className={`tabnum font-display text-xl font-semibold ${due > 0 ? "text-amber-ink" : "text-leaf-ink"}`}>{tk(due)}</div></div>
              </div>
            )}
            {pay && due > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="label">Amount received now (Tk)<input name="amount" inputMode="numeric" defaultValue={due} className="input" /></label>
                <label className="label">Paid by<select name="method" defaultValue="CASH" className="input">{PAYMENT_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                <label className="label">Reference (optional)<input name="reference" placeholder="bKash txn ID…" className="input" /></label>
              </div>
            )}
            {!pay && <p className="text-[13px] text-ink-2">{money && due > 0 ? `${tk(due)} is still to pay. ` : ""}An admin records the payment; you can still complete the check-out.</p>}
            <label className="label">Notes (optional)<textarea name="notes" maxLength={500} placeholder="Room condition, anything left behind…" className="input min-h-[72px] py-2" /></label>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn h-12 px-6 text-[15px]">Complete check-out</button>
              {money && <span className="text-xs text-ink-muted">The final invoice will include the extras.{due > 0 ? " Anything not paid stays on the booking as due." : ""}</span>}
              {!money && <Chip>Trip ends when you complete it</Chip>}
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
