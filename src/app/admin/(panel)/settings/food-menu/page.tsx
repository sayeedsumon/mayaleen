import { Banner, Card, Empty } from "@/components/ui";
import { tk } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { getSetting } from "@/server/staff-notify";
import { kitchenSmsAction, menuItemAction } from "../../../_actions/kitchen";
import { DeleteButton } from "../../../_lib/delete-button";

export default async function FoodMenuPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser("SETTINGS");
  const sp = await searchParams;
  const [items, sms] = await Promise.all([
    prisma.menuItem.findMany({ orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    getSetting("kitchenSms"),
  ]);
  const categories = [...new Set(items.map((i) => i.category))];
  const back = "/admin/settings/food-menu";
  return (
    <div className="flex flex-col gap-5">
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>
      <p className="text-sm text-ink-2">Items staff can order for a booking once it is confirmed or the guests are on board. The price at the time of ordering is used; changing a price here does not change earlier orders. A Super Admin can also add a custom item with any name and price on an order.</p>

      <Card title="Kitchen SMS">
        <form action={kitchenSmsAction} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" name="on" defaultChecked={sms === "1"} className="h-[18px] w-[18px] accent-lake" />Also send an SMS to Booking Managers for each new, changed or cancelled food order</label>
          <button className="btn-ghost btn-sm">Save</button>
        </form>
        <p className="mt-2 text-xs text-ink-muted">Needs the SMS gateway (SMS_URL_TEMPLATE). In-app notifications are always on.</p>
      </Card>

      <Card title={`Menu · ${items.length} item${items.length === 1 ? "" : "s"}`}>
        {items.length === 0 && <Empty>No items yet. Add the first one below.</Empty>}
        {categories.map((cat) => (
          <div key={cat} className="mb-2">
            <div className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">{cat}</div>
            {items.filter((i) => i.category === cat).map((i) => (
              <div key={i.id} className="flex flex-wrap items-end gap-2 border-t border-hair py-2.5">
                <form action={menuItemAction} className="grid min-w-0 flex-1 grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_110px_70px_auto_auto]">
                  <input type="hidden" name="id" value={i.id} />
                  <label className="label text-xs">Name<input name="name" defaultValue={i.name} required className="input" /></label>
                  <label className="label text-xs">Category<input name="category" defaultValue={i.category} list="menu-cats" className="input" /></label>
                  <label className="label text-xs">Price (Tk)<input name="price" inputMode="numeric" defaultValue={i.price} className="input" /></label>
                  <label className="label text-xs">Order<input name="sort" inputMode="numeric" defaultValue={i.sort} className="input" /></label>
                  <label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={i.active} className="h-[18px] w-[18px] accent-lake" />On menu</label>
                  <button className="btn-ghost">Save</button>
                </form>
                {can(user, "DELETE") && <DeleteButton entity="MenuItem" id={i.id} what={`${i.name} (${tk(i.price)})`} back={back} small />}
              </div>
            ))}
          </div>
        ))}
        <datalist id="menu-cats">{["Food", "Snacks", "Drinks", "BBQ", "Dessert", ...categories].filter((c, k, a) => a.indexOf(c) === k).map((c) => <option key={c} value={c} />)}</datalist>
        <form action={menuItemAction} className="mt-3 grid grid-cols-2 items-end gap-2 border-t border-line pt-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_110px_auto]">
          <label className="label text-xs">New item<input name="name" required placeholder="e.g. Chicken BBQ" className="input" /></label>
          <label className="label text-xs">Category<input name="category" defaultValue="Food" list="menu-cats" className="input" /></label>
          <label className="label text-xs">Price (Tk)<input name="price" required inputMode="numeric" className="input" /></label>
          <button className="btn">Add item</button>
        </form>
      </Card>
    </div>
  );
}
