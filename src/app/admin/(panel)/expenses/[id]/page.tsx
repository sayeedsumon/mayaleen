import { notFound } from "next/navigation";
import { toDhakaDate } from "@/domain";
import { Banner, Card, Icon } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { iso } from "@/server/config";
import { prisma } from "@/server/db";
import { EXPENSE_METHODS, expenseHeads } from "@/server/expense-service";
import { updateExpenseAction } from "../../../_actions/expenses";

export default async function EditExpensePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string; error?: string }> }) {
  const user = await requireUser("EXPENSES");
  const { id } = await params;
  const sp = await searchParams;
  const [e, heads] = await Promise.all([prisma.expense.findUnique({ where: { id }, include: { head: true } }), expenseHeads()]);
  if (!e || (!can(user, "VIEW_MONEY") && e.createdBy !== user.id)) notFound();
  const back = /^\/admin\/expenses(\/|$|\?)/.test(sp.back ?? "") ? sp.back! : "/admin/expenses";
  const today = toDhakaDate(new Date());
  const options = heads.some((h) => h.id === e.headId) ? heads : [{ id: e.head.id, name: `${e.head.name} (hidden)` }, ...heads];
  return (
    <div className="flex max-w-[640px] flex-col gap-5">
      <a href={back} className="flex items-center gap-1.5 text-[13px] font-medium no-underline"><Icon name="left" size={14} />Back to expenses</a>
      <h1 className="h1">Change expense</h1>
      <Banner>{sp.error}</Banner>
      <Card>
        <form action={updateExpenseAction.bind(null, id)} className="grid grid-cols-2 gap-3">
          <input type="hidden" name="back" value={back} />
          <label className="label col-span-2 sm:col-span-1">Expense head
            <select name="headId" required defaultValue={e.headId} className="input h-[42px]">{options.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
          </label>
          <label className="label col-span-2 sm:col-span-1">Amount (Tk)<input name="amount" required inputMode="numeric" defaultValue={e.amount} className="input h-[42px]" /></label>
          <label className="label">Date paid<input name="date" type="date" required defaultValue={iso(e.date)} max={today} className="input h-[42px]" /></label>
          <label className="label">Paid by<select name="method" defaultValue={e.method} className="input h-[42px]">{EXPENSE_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="label col-span-2">Paid to (optional)<input name="paidTo" defaultValue={e.paidTo ?? ""} maxLength={120} className="input h-[42px]" /></label>
          <label className="label col-span-2">Note (optional)<input name="note" defaultValue={e.note ?? ""} maxLength={500} className="input h-[42px]" /></label>
          <p className="col-span-2 text-xs text-ink-muted">Added by {e.createdByName} on {fmtDateTime(e.createdAt, true)}. Changes are kept in the change log.</p>
          <button className="btn col-span-2 h-11">Save changes</button>
        </form>
      </Card>
    </div>
  );
}
