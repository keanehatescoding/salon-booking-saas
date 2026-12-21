import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as schema from "../src/db/schema";

describe("database schema", () => {
  it("exports model definitions", () => {
    expect(Object.keys(schema).length).toBeGreaterThan(0);
  });

  it("adds DB check constraints for money and booking/service bounds", () => {
    const drizzleDir = join(process.cwd(), "drizzle");
    const migration = readdirSync(drizzleDir)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(join(drizzleDir, name), "utf8"))
      .join("\n");

    for (const constraint of [
      'ADD CONSTRAINT "bookings_ends_after_starts" CHECK ("bookings"."ends_at" > "bookings"."starts_at")',
      'ADD CONSTRAINT "bookings_price_kes_non_negative" CHECK ("bookings"."price_kes" >= 0)',
      'ADD CONSTRAINT "businesses_deposit_kes_non_negative" CHECK ("businesses"."deposit_kes" >= 0)',
      'ADD CONSTRAINT "payments_amount_kes_non_negative" CHECK ("payments"."amount_kes" >= 0)',
      'ADD CONSTRAINT "services_duration_minutes_positive" CHECK ("services"."duration_minutes" > 0)',
      'ADD CONSTRAINT "services_price_kes_non_negative" CHECK ("services"."price_kes" >= 0)',
    ]) {
      expect(migration).toContain(constraint);
    }
  });
});
