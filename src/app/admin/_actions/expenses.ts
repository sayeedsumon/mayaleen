"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import * as x from "@/server/expense-service";
import { bool, fail, int, str, withParam } from "../_lib/form";

const safeBack = (v: string) => (/^\/admin\/expenses(\/|$|\?)/.test(v) ? v : "/admin/expenses");
const done = (back: string, msg: string): never => {
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/reports");
  redirect(withParam(back, "ok", msg));
};

const read = (form: FormData): x.ExpenseInput => ({
  headId: str(form, "headId"), date: str(form, "date"), amount: int(form, "amount"),
  method: str(form, "method"), paidTo: str(form, "paidTo"), note: str(form, "note"),
});

export async function addExpenseAction(form: FormData) {
  const u = await requireUser("EXPENSES");
  const back = safeBack(str(form, "back"));
  let e: Awaited<ReturnType<typeof x.addExpense>>;
  try { e = await x.addExpense(read(form), u.id); } catch (err) { fail(back, err); }
  done(back, `Saved: Tk ${e.amount.toLocaleString("en-US")} for ${e.head.name}.`);
}

export async function updateExpenseAction(id: string, form: FormData) {
  const u = await requireUser("EXPENSES");
  try { await x.updateExpense(id, read(form), u.id, can(u, "VIEW_MONEY")); } catch (err) { fail(`/admin/expenses/${id}`, err); }
  done(safeBack(str(form, "back")), "Expense updated.");
}

export async function expenseHeadAction(form: FormData) {
  const u = await requireUser("EXPENSES");
  const back = safeBack(str(form, "back"));
  const id = str(form, "id") || undefined;
  try {
    await x.saveExpenseHead({ id, name: str(form, "name"), ...(id && { active: bool(form, "active") }) }, u.id);
  } catch (err) { fail(back, err); }
  done(back, id ? "Expense head saved." : "Expense head added.");
}
