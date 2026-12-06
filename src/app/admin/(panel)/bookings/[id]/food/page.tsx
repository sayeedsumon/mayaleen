import { notFound } from "next/navigation";
import { Banner, Icon } from "@/components/ui";
import { fmtDateLong, plural } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can, isSuperAdmin } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { ORDERABLE } from "@/server/kitchen-service";
import { saveFoodOrderAction } from "../../../../_actions/kitchen";
import { toDhakaLocal } from "../../../../_lib/form";
import { OrderForm } from "./order-form";

export default async function OrderFoodPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ order?: string; error?: string }> }) {
  const user = await requireUser("FOOD_ORDER");
  const { id } = await params;
  const sp = await searchParams;
  const [b, items, order] = await Promise.all([
    prisma.booking.findUnique({ where: { id }, include: { leadGuest: { select: { name: true } }, nights: { include: { cabin: { select: { name: true } } } }, guests: { select: { id: true } } } }),
    prisma.menuItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    sp.order ? prisma.foodOrder.findUnique({ where: { id: sp.order }, include: { lines: true } }) : null,
  ]);
  if (!b || (order && order.bookingId !== id)) notFound();
  const back = `/admin/bookings/${id}`;
  const canOrder = ORDERABLE.includes(b.status);
  const editable = !order || ["NEW", "PREPARING"].includes(order.status);
  const qty: Record<string, number> = {};
  for (const l of order?.lines ?? []) if (l.menuItemId) qty[l.menuItemId] = (qty[l.menuItemId] ?? 0) + l.qty;
  const custom = (order?.lines ?? []).filter((l) => l.custom || !l.menuItemId || !items.some((i) => i.id === l.menuItemId)).map((l) => ({ name: l.name, unitPrice: l.unitPrice, qty: l.qty }));

  return (
    <div className="flex max-w-[860px] flex-col gap-5">
      <a href={back} className="flex items-center gap-1.5 text-[13px] font-medium no-underline"><Icon name="left" size={14} />Back to the booking</a>
      <Banner>{sp.error}</Banner>
      <header>
        <div className="eyebrow">{b.reference} · {fmtDateLong(b.tripDate)} · {b.type === "FULL_BOAT" ? "Full Boat" : b.nights.map((n) => n.cabin.name).join(", ")} · {plural(b.guests.length, "guest")}</div>
        <h1 className="h1 mt-0.5">{order ? "Change food order" : "Order food"} · {b.leadGuest.name}</h1>
      </header>
      {!canOrder ? (
        <Banner tone="warn">Food can be ordered once the booking is confirmed, or while the guests are on board.</Banner>
      ) : !editable ? (
        <Banner tone="warn">This order is already {order!.status.toLowerCase()}. Place a new order instead.</Banner>
      ) : (
        <OrderForm
          action={saveFoodOrderAction.bind(null, id)}
          orderId={order?.id}
          items={items.map((i) => ({ id: i.id, name: i.name, category: i.category, price: i.price }))}
          initialQty={qty}
          initialCustom={custom}
          allowCustom={isSuperAdmin(user)}
          showPrices={can(user, "VIEW_MONEY")}
          serveAt={order?.serveAt ? toDhakaLocal(order.serveAt) : ""}
          note={order?.note ?? ""}
        />
      )}
    </div>
  );
}
