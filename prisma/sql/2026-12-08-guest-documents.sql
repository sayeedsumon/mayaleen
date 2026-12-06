-- Part 3 of the December changes: NID photos guests upload with their payment proof (staff-only). Safe to run more than once.
CREATE TABLE IF NOT EXISTS "GuestDocument" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'NID',
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuestDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GuestDocument_bookingId_idx" ON "GuestDocument"("bookingId");
DO $$ BEGIN ALTER TABLE "GuestDocument" ADD CONSTRAINT "GuestDocument_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
