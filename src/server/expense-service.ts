import { RuleError, toDhakaDate, type ISODate } from "@/domain";
import { writeAudit } from "./audit";
import { dbDate, iso } from "./config";
import { prisma } from "./db";

export const EXPENSE_METHODS = [["CASH", "Cash"], ["BKASH", "bKash"], ["NAGAD", "Nagad"], ["BANK", "Bank transfer"]] as const;
const METHODS = EXPENSE_METHODS.map(([v]) => v) as string[];
const MAX = 10_000_000;

const userName = async (id: string) => (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "Staff";

// ---------- Heads ----------

export async function saveExpenseHead(input: { id?: string; name: string; active?: boolean }, actor: string) {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) throw new RuleError("HEAD_NAME", "Give the expense head a name");
  if (name.length > 60) throw new RuleError("HEAD_NAME", "Keep the name under 60 letters");
  const clash = await prisma.expenseHead.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(input.id && { NOT: { id: input.id } }) } });
  if (clash) throw new RuleError("HEAD_EXISTS", `“${clash.name}” already exists${clash.active ? "" : " (hidden). Show it again instead"}`);
  const before = input.id ? await prisma.expenseHead.findUnique({ where: { id: input.id } }) : null;
  if (input.id && !before) throw new RuleError("NOT_FOUND", "That expense head was removed");
  const data = { name, ...(input.active !== undefined && { active: input.active }) };
  const head = input.id
    ? await prisma.expenseHead.update({ where: { id: input.id }, data })
    : await prisma.expenseHead.create({ data: { ...data, sort: ((await prisma.expenseHead.aggregate({ _max: { sort: true } }))._max.sort ?? 0) + 1 } });
  await writeAudit(prisma, { entity: "ExpenseHead", entityId: head.id, action: input.id ? "EXPENSE_HEAD_UPDATED" : "EXPENSE_HEAD_ADDED", actor, before, after: data });
  return head;
}

export const expenseHeads = (all = false) =>
  prisma.expenseHead.findMany({ where: all ? {} : { active: true }, orderBy: [{ sort: "asc" }, { name: "asc" }], include: { _count: { select: { expenses: true } } } });

// ---------- Expenses ----------

export interface ExpenseInput { headId: string; date: string; amount: number; method?: string; paidTo?: string; note?: string }

function clean(input: ExpenseInput, now: Date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(`${input.date}T00:00:00Z`))) throw new RuleError("BAD_DATE", "Choose the date it was paid");
  if (input.date > toDhakaDate(now)) throw new RuleError("FUTURE_DATE", "The date cannot be in the future");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new RuleError("BAD_AMOUNT", "Enter the amount paid, in whole taka");
  if (input.amount > MAX) throw new RuleError("BAD_AMOUNT", "That amount looks too large");
  const method = METHODS.includes(input.method ?? "") ? input.method! : "CASH";
  return {
    headId: input.headId, date: dbDate(input.date as ISODate), amount: input.amount, method,
    paidTo: input.paidTo?.trim().slice(0, 120) || null, note: input.note?.trim().slice(0, 500) || null,
  };
}

async function activeHead(id: string, allowHidden?: string) {
  const h = await prisma.expenseHead.findUnique({ where: { id } });
  if (!h || (!h.active && h.id !== allowHidden)) throw new RuleError("NO_HEAD", "Choose an expense head");
  return h;
}

export async function addExpense(input: ExpenseInput, actor: string, now = new Date()) {
  const data = clean(input, now);
  await activeHead(data.headId);
  const e = await prisma.expense.create({ data: { ...data, createdBy: actor, createdByName: await userName(actor) }, include: { head: true } });
  await writeAudit(prisma, { entity: "Expense", entityId: e.id, action: "EXPENSE_ADDED", actor, after: { head: e.head.name, date: input.date, amount: e.amount, method: e.method, paidTo: e.paidTo, note: e.note } });
  return e;
}

/** Staff can change their own entries; people who see all money can change anyone's. */
export async function updateExpense(id: string, input: ExpenseInput, actor: string, canAll: boolean, now = new Date()) {
  const before = await prisma.expense.findUnique({ where: { id }, include: { head: true } });
  if (!before) throw new RuleError("NOT_FOUND", "That expense was removed");
  if (!canAll && before.createdBy !== actor) throw new RuleError("NO_PERMISSION", "You can only change expenses you added");
  const data = clean(input, now);
  await activeHead(data.headId, before.headId);
  const e = await prisma.expense.update({ where: { id }, data, include: { head: true } });
  await writeAudit(prisma, {
    entity: "Expense", entityId: id, action: "EXPENSE_UPDATED", actor,
    before: { head: before.head.name, date: iso(before.date), amount: before.amount, method: before.method, paidTo: before.paidTo, note: before.note },
    after: { head: e.head.name, date: input.date, amount: e.amount, method: e.method, paidTo: e.paidTo, note: e.note },
  });
  return e;
}

export interface ExpenseFilter { from: ISODate; to: ISODate; headId?: string; onlyBy?: string }

export async function listExpenses(f: ExpenseFilter) {
  const where = {
    date: { gte: dbDate(f.from), lte: dbDate(f.to) },
    ...(f.headId && { headId: f.headId }),
    ...(f.onlyBy && { createdBy: f.onlyBy }),
  };
  const rows = await prisma.expense.findMany({ where, include: { head: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  const total = rows.reduce((n, r) => n + r.amount, 0);
  const byHead = new Map<string, { name: string; amount: number; count: number }>();
  for (const r of rows) {
    const h = byHead.get(r.headId) ?? { name: r.head.name, amount: 0, count: 0 };
    h.amount += r.amount; h.count++;
    byHead.set(r.headId, h);
  }
  const byMethod: Record<string, number> = {};
  for (const r of rows) byMethod[r.method] = (byMethod[r.method] ?? 0) + r.amount;
  return { rows, total, byHead: [...byHead.values()].sort((a, b) => b.amount - a.amount), byMethod };
}
