import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { deleteRecord } from "@/server/delete-service";
import * as x from "@/server/expense-service";
import { buildReport, monthlyTrend } from "@/server/reports-service";
import { BUILT_IN_ROLES, can } from "@/server/auth/permissions";
import { resetBookings } from "./helpers";

const NOW = new Date("2026-12-17T06:00:00Z");
let owner: { id: string }, manager: { id: string }, bazar: { id: string };

beforeEach(async () => {
  await resetBookings();
  await prisma.expense.deleteMany();
  await prisma.expenseHead.deleteMany({ where: { NOT: { id: { startsWith: "exh_" } } } });
  await prisma.expenseHead.updateMany({ data: { active: true } });
  await prisma.user.deleteMany({ where: { mobile: { startsWith: "0197" } } });
  owner = await prisma.user.findFirstOrThrow({ where: { adminRole: { key: "SUPER_ADMIN" } } });
  manager = await prisma.user.create({ data: { name: "Mamun Manager", mobile: "01970000001", roleId: "role_manager", pwHash: "x" } });
  bazar = await prisma.expenseHead.findUniqueOrThrow({ where: { id: "exh_bazar" } });
});

describe("expense heads", () => {
  it("adds, renames and hides heads; no duplicate names", async () => {
    const gas = await x.saveExpenseHead({ name: "  Gas   cylinder " }, manager.id);
    expect(gas.name).toBe("Gas cylinder");
    await expect(x.saveExpenseHead({ name: "gas CYLINDER" }, owner.id)).rejects.toMatchObject({ code: "HEAD_EXISTS" });
    await x.saveExpenseHead({ id: gas.id, name: "Gas", active: false }, owner.id);
    expect((await x.expenseHeads()).some((h) => h.id === gas.id)).toBe(false);
    expect((await x.expenseHeads(true)).find((h) => h.id === gas.id)!.name).toBe("Gas");
    // a hidden head can't take new expenses
    await expect(x.addExpense({ headId: gas.id, date: "2026-12-10", amount: 500 }, owner.id, NOW)).rejects.toMatchObject({ code: "NO_HEAD" });
  });

  it("a head with expenses cannot be deleted, only hidden", async () => {
    await x.addExpense({ headId: bazar.id, date: "2026-12-10", amount: 500 }, owner.id, NOW);
    await expect(deleteRecord("ExpenseHead", bazar.id, owner.id, "test")).rejects.toMatchObject({ code: "HEAD_IN_USE" });
  });
});

describe("expenses", () => {
  it("checks the amount and date, records who added it, and logs it", async () => {
    await expect(x.addExpense({ headId: bazar.id, date: "2026-12-10", amount: 0 }, manager.id, NOW)).rejects.toMatchObject({ code: "BAD_AMOUNT" });
    await expect(x.addExpense({ headId: bazar.id, date: "2026-12-18", amount: 100 }, manager.id, NOW)).rejects.toMatchObject({ code: "FUTURE_DATE" });
    const e = await x.addExpense({ headId: bazar.id, date: "2026-12-10", amount: 3200, method: "BKASH", paidTo: "Kaptai bazar", note: "Fish & rice" }, manager.id, NOW);
    expect(e).toMatchObject({ amount: 3200, method: "BKASH", createdByName: "Mamun Manager", paidTo: "Kaptai bazar" });
    expect(await prisma.auditLog.count({ where: { entity: "Expense", entityId: e.id, action: "EXPENSE_ADDED", actorName: "Mamun Manager" } })).toBe(1);
  });

  it("staff can change only their own; admins who see money can change anyone's", async () => {
    const e = await x.addExpense({ headId: bazar.id, date: "2026-12-10", amount: 1000 }, owner.id, NOW);
    await expect(x.updateExpense(e.id, { headId: bazar.id, date: "2026-12-10", amount: 900 }, manager.id, false, NOW)).rejects.toMatchObject({ code: "NO_PERMISSION" });
    const mine = await x.addExpense({ headId: bazar.id, date: "2026-12-11", amount: 400 }, manager.id, NOW);
    await x.updateExpense(mine.id, { headId: "exh_clean", date: "2026-12-11", amount: 450 }, manager.id, false, NOW);
    await x.updateExpense(e.id, { headId: bazar.id, date: "2026-12-10", amount: 950 }, owner.id, true, NOW);
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: mine.id } })).amount).toBe(450);
    expect(await prisma.auditLog.count({ where: { entity: "Expense", action: "EXPENSE_UPDATED" } })).toBe(2);
  });

  it("lists by date range with totals by head; a manager sees only their own", async () => {
    await x.addExpense({ headId: bazar.id, date: "2026-12-02", amount: 2000 }, owner.id, NOW);
    await x.addExpense({ headId: bazar.id, date: "2026-12-05", amount: 1500 }, manager.id, NOW);
    await x.addExpense({ headId: "exh_light", date: "2026-12-06", amount: 4000 }, owner.id, NOW);
    await x.addExpense({ headId: "exh_light", date: "2026-11-30", amount: 9999 }, owner.id, NOW); // outside the range
    const r = await x.listExpenses({ from: "2026-12-01", to: "2026-12-31" });
    expect(r.total).toBe(7500);
    expect(r.byHead).toEqual([{ name: "Electricity (Light)", amount: 4000, count: 1 }, { name: "Bazar", amount: 3500, count: 2 }]);
    expect((await x.listExpenses({ from: "2026-12-01", to: "2026-12-31", onlyBy: manager.id })).total).toBe(1500);
    expect((await x.listExpenses({ from: "2026-12-01", to: "2026-12-31", headId: bazar.id })).total).toBe(3500);
  });

  it("shows in reports as expenses and profit", async () => {
    await x.addExpense({ headId: bazar.id, date: "2026-12-05", amount: 1500 }, owner.id, NOW);
    await x.addExpense({ headId: "exh_light", date: "2026-12-06", amount: 4000 }, owner.id, NOW);
    const r = await buildReport("2026-12-01", "2026-12-31");
    expect(r.expenses).toMatchObject({ total: 5500, count: 2 });
    expect(r.expenses.byHead[0]).toEqual(["Electricity (Light)", 4000]);
    const trend = await monthlyTrend("2026-12-31");
    expect(trend[11]).toMatchObject({ month: "2026-12", expenses: 5500 });
  });

  it("Regular Admin and Booking Manager can add expenses", () => {
    for (const key of ["ADMIN", "BOOKING_MANAGER"]) {
      const r = BUILT_IN_ROLES.find((x) => x.key === key)!;
      expect(can({ adminRole: { key: r.key, capabilities: r.capabilities } }, "EXPENSES")).toBe(true);
    }
  });
});
