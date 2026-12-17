-- Expenses: heads (Bazar, Electricity…) and the money paid out under them. Safe to run more than once.
CREATE TABLE IF NOT EXISTS "ExpenseHead" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseHead_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "Expense" (
    "id" TEXT NOT NULL,
    "headId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'CASH',
    "paidTo" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseHead_name_key" ON "ExpenseHead"("name");
CREATE INDEX IF NOT EXISTS "Expense_date_idx" ON "Expense"("date");
CREATE INDEX IF NOT EXISTS "Expense_headId_idx" ON "Expense"("headId");
DO $$ BEGIN ALTER TABLE "Expense" ADD CONSTRAINT "Expense_headId_fkey" FOREIGN KEY ("headId") REFERENCES "ExpenseHead"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Starter heads (rename, hide or add more in the app).
INSERT INTO "ExpenseHead" ("id", "name", "sort") VALUES
  ('exh_bazar', 'Bazar', 1), ('exh_light', 'Electricity (Light)', 2), ('exh_clean', 'Cleaning', 3),
  ('exh_fuel', 'Fuel', 4), ('exh_salary', 'Staff salary', 5), ('exh_repair', 'Repairs & maintenance', 6), ('exh_other', 'Other', 99)
ON CONFLICT DO NOTHING;

-- Regular Admin and Booking Manager may add expenses.
UPDATE "AdminRole" SET "capabilities" = array_append("capabilities", 'EXPENSES')
WHERE "id" IN ('role_admin', 'role_manager') AND NOT ('EXPENSES' = ANY("capabilities"));
