import { getCurrentUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { iso } from "@/server/config";
import { EXPENSE_METHODS, listExpenses } from "@/server/expense-service";
import { resolveRange } from "@/server/reports-service";

const esc = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formulas
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const METHOD = Object.fromEntries(EXPENSE_METHODS) as Record<string, string>;

/** Expenses as CSV (opens in Excel). Only for people who can see all money. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "EXPENSES") || !can(user, "VIEW_MONEY")) return new Response("Unauthorized", { status: 401 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { from, to } = resolveRange(sp);
  const r = await listExpenses({ from, to, headId: sp.head || undefined });
  const lines = [
    ["Date", "Expense head", "Amount (Tk)", "Paid by", "Paid to", "Note", "Added by"],
    ...r.rows.map((e) => [iso(e.date), e.head.name, e.amount, METHOD[e.method] ?? e.method, e.paidTo, e.note, e.createdByName]),
    [], ["Total", "", r.total],
    [], ["Expense head", "Count", "Amount (Tk)"], ...r.byHead.map((h) => [h.name, h.count, h.amount]),
  ].map((row) => row.map(esc).join(","));
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="mayaleen-expenses-${from}-to-${to}.csv"`, "cache-control": "private, no-store" },
  });
}
