"use client";

import { useState } from "react";

type Item = { id: string; name: string; category: string; price: number };
type Custom = { name: string; unitPrice: number; qty: number };

/** Pick menu items with + / −, and (Super Admin) add custom items with any name and price. */
export function OrderForm({ action, orderId, items, initialQty, initialCustom, allowCustom, showPrices, serveAt, note }: {
  action: (f: FormData) => void; orderId?: string; items: Item[]; initialQty: Record<string, number>; initialCustom: Custom[];
  allowCustom: boolean; showPrices: boolean; serveAt: string; note: string;
}) {
  const [qty, setQty] = useState<Record<string, number>>(initialQty);
  const [custom, setCustom] = useState<Custom[]>(initialCustom);
  const cats = [...new Set(items.map((i) => i.category))];
  const lines = [
    ...items.filter((i) => (qty[i.id] ?? 0) > 0).map((i) => ({ menuItemId: i.id, qty: qty[i.id] })),
    ...custom.filter((c) => c.name.trim() && c.qty > 0).map((c) => ({ name: c.name, unitPrice: c.unitPrice, qty: c.qty })),
  ];
  const total = items.reduce((n, i) => n + (qty[i.id] ?? 0) * i.price, 0) + custom.reduce((n, c) => n + c.qty * c.unitPrice, 0);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const set = (id: string, d: number) => setQty((q) => ({ ...q, [id]: Math.max(0, (q[id] ?? 0) + d) }));
  const tk = (n: number) => `Tk ${n.toLocaleString("en-US")}`;

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {orderId && <input type="hidden" name="orderId" value={orderId} />}
      {items.length === 0 && <p className="rounded-xl bg-sand p-4 text-sm text-ink-2">The food menu is empty. A Super Admin can add items in Settings › Food menu{allowCustom ? ", or add a custom item below" : ""}.</p>}
      {cats.map((c) => (
        <fieldset key={c} className="card p-4">
          <legend className="px-1 text-sm font-semibold">{c}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {items.filter((i) => i.category === c).map((i) => {
              const n = qty[i.id] ?? 0;
              return (
                <div key={i.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${n > 0 ? "border-lake bg-lake-faint" : "border-line bg-white"}`}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{i.name}</div>
                    {showPrices && <div className="text-xs text-ink-muted">{tk(i.price)}</div>}
                  </div>
                  <button type="button" onClick={() => set(i.id, -1)} disabled={n === 0} aria-label={`One less ${i.name}`} className="h-10 w-10 rounded-[10px] border border-field bg-white text-lg disabled:opacity-40">−</button>
                  <span className="w-7 text-center text-[17px] font-semibold" aria-live="polite">{n}</span>
                  <button type="button" onClick={() => set(i.id, 1)} aria-label={`One more ${i.name}`} className="h-10 w-10 rounded-[10px] border border-field bg-white text-lg">+</button>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      {(allowCustom || custom.length > 0) && (
        <fieldset className="card flex flex-col gap-2.5 p-4">
          <legend className="px-1 text-sm font-semibold">Custom items {allowCustom ? "(any name and price)" : "(added by a Super Admin)"}</legend>
          {custom.map((c, k) => (
            <div key={k} className="grid grid-cols-[minmax(0,2fr)_110px_80px_auto] items-end gap-2">
              <label className="label text-xs">Item<input value={c.name} disabled={!allowCustom} onChange={(e) => setCustom((cs) => cs.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)))} className="input" /></label>
              <label className="label text-xs">Price (Tk)<input value={c.unitPrice || ""} inputMode="numeric" disabled={!allowCustom} onChange={(e) => setCustom((cs) => cs.map((x, j) => (j === k ? { ...x, unitPrice: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} className="input" /></label>
              <label className="label text-xs">Qty<input value={c.qty} inputMode="numeric" onChange={(e) => setCustom((cs) => cs.map((x, j) => (j === k ? { ...x, qty: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} className="input" /></label>
              <button type="button" onClick={() => setCustom((cs) => cs.filter((_, j) => j !== k))} className="btn-danger h-10">Remove</button>
            </div>
          ))}
          {allowCustom && <button type="button" onClick={() => setCustom((cs) => [...cs, { name: "", unitPrice: 0, qty: 1 }])} className="btn-ghost self-start">+ Add a custom item</button>}
        </fieldset>
      )}

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <label className="label">Serve at (optional)<input type="datetime-local" name="serveAt" defaultValue={serveAt} className="input" /></label>
        <label className="label">Note for the kitchen (optional)<input name="note" defaultValue={note} maxLength={300} placeholder="e.g. less spicy, for the rooftop" className="input" /></label>
      </div>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-lg">
        <div className="flex-1 text-sm"><b>{count}</b> item{count === 1 ? "" : "s"}{showPrices && count > 0 ? <> · <b>{tk(total)}</b></> : null}</div>
        <button disabled={count === 0} className="btn h-11">{orderId ? "Save changes" : "Send to kitchen"}</button>
      </div>
    </form>
  );
}
