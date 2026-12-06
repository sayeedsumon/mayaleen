-- Part 1 of the December changes: admin types, staff linked to a type, names in the change log,
-- deleted-item copies. Safe to run more than once. Existing staff keep their access:
-- Owner (ADMIN) -> Super Admin, Manager -> Regular Admin, Front desk -> Booking Manager.
BEGIN;

CREATE TABLE IF NOT EXISTS "AdminRole" (
    "id" TEXT NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "capabilities" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminRole_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AdminRole_key_key" ON "AdminRole"("key");
CREATE UNIQUE INDEX IF NOT EXISTS "AdminRole_name_key" ON "AdminRole"("name");

INSERT INTO "AdminRole" ("id", "key", "name", "description", "capabilities") VALUES
  ('role_super', 'SUPER_ADMIN', 'Super Admin', 'Everything, including settings, staff, the change log and deleting.',
   ARRAY['CALENDAR','BOOKINGS_CREATE','BOOKINGS_PAST','BOOKINGS_APPROVE','PAYMENTS','VIEW_MONEY','BOARDING','FOOD_ORDER','KITCHEN','REPORTS','SETTINGS','STAFF','AUDIT','DELETE']),
  ('role_admin', 'ADMIN', 'Regular Admin', 'Bookings, approvals, invoices, payments, food orders and boarding.',
   ARRAY['CALENDAR','BOOKINGS_CREATE','BOOKINGS_PAST','BOOKINGS_APPROVE','PAYMENTS','VIEW_MONEY','BOARDING','FOOD_ORDER','KITCHEN']),
  ('role_manager', 'BOOKING_MANAGER', 'Booking Manager', 'Check-in, check-out and the kitchen.',
   ARRAY['BOARDING','KITCHEN'])
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "roleId" TEXT;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'User' AND column_name = 'role') THEN
    UPDATE "User" SET "roleId" = CASE "role"::text WHEN 'ADMIN' THEN 'role_super' WHEN 'MANAGER' THEN 'role_admin' ELSE 'role_manager' END
      WHERE "roleId" IS NULL;
    ALTER TABLE "User" DROP COLUMN "role";
  END IF;
END $$;
UPDATE "User" SET "roleId" = 'role_manager' WHERE "roleId" IS NULL;
ALTER TABLE "User" ALTER COLUMN "roleId" SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "AdminRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DROP TYPE IF EXISTS "Role";

ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "actorName" TEXT;
CREATE INDEX IF NOT EXISTS "AuditLog_at_idx" ON "AuditLog"("at");
-- Fill in names for the entries written before names were stored.
UPDATE "AuditLog" a SET "actorName" = u."name" FROM "User" u WHERE a."actor" = u."id" AND a."actorName" IS NULL;
UPDATE "AuditLog" SET "actorName" = 'System' WHERE "actor" = 'system' AND "actorName" IS NULL;
UPDATE "AuditLog" SET "actorName" = 'Guest (website)' WHERE "actor" IN ('guest', 'ONLINE', 'WEBSITE') AND "actorName" IS NULL;

CREATE TABLE IF NOT EXISTS "DeletedRecord" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT,
    "deletedBy" TEXT NOT NULL,
    "deletedByName" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeletedRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "DeletedRecord_at_idx" ON "DeletedRecord"("at");

COMMIT;
