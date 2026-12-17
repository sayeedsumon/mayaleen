import { toDhakaDate } from "@/domain";
import { Banner, Card, Empty, Icon, PageHeader, Stat } from "@/components/ui";
import { fmtDate, plural, tk } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { iso } from "@/server/config";
import { EXPENSE_METHODS, expenseHeads, listExpenses } from "@/server/expense-service";
import { RANGE_PRESETS, resolveRange } from "@/server/reports-service";
import { addExpenseAction, expenseHeadAction } from "../../_actions/expenses";
import { DeleteButton } from "../../_lib/delete-button";

const METHOD = Object.fromEntries(EXPENSE_METHODS) as Record<string, string>;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; head?: string; ok?: string; error?: string }> }) {
  const user = await requireUser("EXPENSES");
  const sp = await searchParams;
  const all = can(user, "VIEW_MONEY"); // sees everyone's expenses and totals
  const del = can(user, "DELETE");
  const { range, from, to } = resolveRange({ ...sp, range: sp.range === "next-month" ? "this-month" : sp.range });
  const [heads, allHeads, list] = await Promise.all([
    expenseHeads(), expenseHeads(true),
    listExpenses({ from, to, headId: sp.head || undefined, onlyBy: all ? undefined : user.id }),
  ]);
  const today = toDhakaDate(new Date());
  const q = new URLSearchParams({ range, from, to, ...(sp.head ? { head: sp.head } : {}) }).toString();
  const here = `/admin/expenses?${q}`;
  const max = Math.max(1, ...list.byHead.map((h) => h.amount));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader eyebrow={`${fmtDate(from)} ${from.slice(0, 4)} – ${fmtDate(to)} ${to.slice(0, 4)}${all ? "" : " · your entries"}`} title="Expenses">
        {all && <a href={`/admin/expenses/export?${q}`} className="btn-ghost"><Icon name="download" size={16} />Download for Excel</a>}
      </PageHeader>
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Add an expense">
          {heads.length === 0 ? <Empty>Add an expense head first (below).</Empty> : (
            <form action={addExpenseAction} className="grid grid-cols-2 gap-3">
              <input type="hidden" name="back" value={here} />
              <label className="label col-span-2 sm:col-span-1">Expense head
                <select name="headId" required className="input h-[42px]" defaultValue="">
                  <option value="" disabled>Choose…</option>
                  {heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </label>
              <label className="label col-span-2 sm:col-span-1">Amount (Tk)<input name="amount" required inputMode="numeric" placeholder="e.g. 2500" className="input h-[42px]" /></label>
              <label className="label">Date paid<input name="date" type="date" required defaultValue={today} max={today} className="input h-[42px]" /></label>
              <label className="label">Paid by<select name="method" defaultValue="CASH" className="input h-[42px]">{EXPENSE_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label className="label col-span-2">Paid to (optional)<input name="paidTo" maxLength={120} placeholder="Shop, person or company" className="input h-[42px]" /></label>
              <label className="label col-span-2">Note (optional)<input name="note" maxLength={500} placeholder="What it was for, receipt number…" className="input h-[42px]" /></label>
              <button className="btn col-span-2 h-11">Save expense</button>
            </form>
          )}
        </Card>

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Stat tone="lake" label={all ? "Total spent" : "You added"} value={tk(list.total)} note={plural(list.rows.length, "expense")} />
            <Stat label="Biggest head" value={list.byHead[0] ? tk(list.byHead[0].amount) : "–"} note={list.byHead[0]?.name ?? "Nothing yet"} />
          </div>
          <Card title="By expense head">
            {list.byHead.length === 0 ? <Empty>No expenses in these dates.</Empty> : (
              <div className="flex flex-col gap-3">
                {list.byHead.map((h) => (
                  <div key={h.name} className="flex flex-col gap-1.5">
                    <div className="flex justify-between gap-3 text-[13px]"><span className="min-w-0 truncate">{h.name} <span className="text-ink-muted">· {h.count}</span></span><span className="tabnum whitespace-nowrap font-semibold">{tk(h.amount)} · {Math.round((h.amount / Math.max(1, list.total)) * 100)}%</span></div>
                    <div className="h-2 rounded bg-hair"><div className="h-2 rounded bg-[#C2703D]" style={{ width: `${(h.amount / max) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4">
          <div className="flex flex-wrap gap-2">
            {RANGE_PRESETS.filter(([k]) => k !== "custom" && k !== "next-month").map(([k, l]) => (
              <a key={k} href={`/admin/expenses?range=${k}${sp.head ? `&head=${sp.head}` : ""}`} aria-current={range === k ? "page" : undefined}
                className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold no-underline ${range === k ? "border-lake bg-lake text-white hover:text-white" : "border-line bg-white text-ink hover:border-lake"}`}>{l}</a>
            ))}
          </div>
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="range" value="custom" />
            <label className="label text-xs font-semibold text-ink-muted">From<input type="date" name="from" defaultValue={from} className="input" /></label>
            <label className="label text-xs font-semibold text-ink-muted">To<input type="date" name="to" defaultValue={to} className="input" /></label>
            <label className="label text-xs font-semibold text-ink-muted">Head
              <select name="head" defaultValue={sp.head ?? ""} className="input">
                <option value="">All heads</option>
                {allHeads.map((h) => <option key={h.id} value={h.id}>{h.name}{h.active ? "" : " (hidden)"}</option>)}
              </select>
            </label>
            <button className="btn-ghost">Show</button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead><tr className="text-left text-xs text-ink-muted">
              <th className="border-b border-line px-5 py-2.5 font-semibold">Date</th>
              <th className="border-b border-line px-2 py-2.5 font-semibold">Head</th>
              <th className="border-b border-line px-2 py-2.5 font-semibold">Paid to · note</th>
              <th className="border-b border-line px-2 py-2.5 font-semibold">Paid by</th>
              <th className="border-b border-line px-2 py-2.5 font-semibold">Added by</th>
              <th className="border-b border-line px-2 py-2.5 text-right font-semibold">Amount</th>
              <th className="border-b border-line px-5 py-2.5" />
            </tr></thead>
            <tbody>
              {list.rows.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap border-b border-hair px-5 py-3">{fmtDate(iso(e.date))}</td>
                  <td className="border-b border-hair px-2 py-3 font-medium">{e.head.name}</td>
                  <td className="border-b border-hair px-2 py-3 text-ink-2">{[e.paidTo, e.note].filter(Boolean).join(" · ") || "–"}</td>
                  <td className="whitespace-nowrap border-b border-hair px-2 py-3 text-ink-2">{METHOD[e.method] ?? e.method}</td>
                  <td className="whitespace-nowrap border-b border-hair px-2 py-3 text-ink-2">{e.createdByName}</td>
                  <td className="tabnum whitespace-nowrap border-b border-hair px-2 py-3 text-right font-semibold">{tk(e.amount)}</td>
                  <td className="whitespace-nowrap border-b border-hair px-5 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {(all || e.createdBy === user.id) && <a href={`/admin/expenses/${e.id}?back=${encodeURIComponent(here)}`} className="btn-ghost btn-sm">Edit</a>}
                      {del && <DeleteButton entity="Expense" id={e.id} what={`this expense (${e.head.name}, ${tk(e.amount)})`} back={here} after={here} small />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            {list.rows.length > 0 && (
              <tfoot><tr><td colSpan={5} className="px-5 py-3 text-right text-sm font-semibold">Total</td><td className="tabnum whitespace-nowrap px-2 py-3 text-right font-display text-lg font-semibold">{tk(list.total)}</td><td /></tr></tfoot>
            )}
          </table>
        </div>
        {list.rows.length === 0 && <Empty>No expenses in these dates.</Empty>}
      </section>

      <Card title="Expense heads" action={<span className="text-xs text-ink-muted">Hidden heads stay on old expenses but can't be chosen for new ones.</span>}>
        <form action={expenseHeadAction} className="mb-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="back" value={here} />
          <label className="label min-w-[220px] flex-1">New expense head<input name="name" required maxLength={60} placeholder="e.g. Gas cylinder, Boat fuel, Internet" className="input h-[42px]" /></label>
          <button className="btn h-[42px]">Add head</button>
        </form>
        <div className="flex flex-col">
          {allHeads.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center gap-2 border-t border-hair py-2.5">
            <form action={expenseHeadAction} className="flex flex-1 flex-wrap items-center gap-2">
              <input type="hidden" name="back" value={here} /><input type="hidden" name="id" value={h.id} />
              <input name="name" defaultValue={h.name} required maxLength={60} aria-label="Head name" className="input h-9 min-w-[180px] flex-1" />
              <span className="w-24 text-xs text-ink-muted">{plural(h._count.expenses, "expense")}</span>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="active" defaultChecked={h.active} className="h-[18px] w-[18px] accent-lake" />In use</label>
              <button className="btn-ghost btn-sm">Save</button>
            </form>
              {del && h._count.expenses === 0 && <DeleteButton entity="ExpenseHead" id={h.id} what={`the head “${h.name}”`} back={here} after={here} small />}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
