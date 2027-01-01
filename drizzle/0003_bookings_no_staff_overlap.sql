-- Custom migration: drizzle-kit cannot express exclusion constraints.
-- btree_gist provides GiST equality for uuid so staff_id can sit in the constraint
-- alongside the time range. It is a trusted extension (Postgres 13+), so a database
-- owner without superuser can create it.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
-- A staff member cannot hold two live bookings whose [starts_at, ends_at) ranges overlap.
-- Back-to-back bookings (one ends exactly when the next starts) are allowed. Cancelled and
-- no-show bookings free their slot; bookings without a staff member are not constrained.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_staff_overlap" EXCLUDE USING gist (
  "staff_id" WITH =,
  tstzrange("starts_at", "ends_at", '[)') WITH &&
) WHERE ("staff_id" IS NOT NULL AND "status" IN ('pending', 'confirmed', 'completed'));
