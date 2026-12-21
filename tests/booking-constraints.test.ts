import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Runs the checked-in migrations against a real Postgres and checks the booking
// invariants the database enforces. Skipped unless TEST_DATABASE_URL is set (CI sets it);
// every test runs in a transaction that is rolled back.
const url = process.env.TEST_DATABASE_URL;

const OWNER = "00000000-0000-4000-8000-000000000001";
const BIZ_A = "10000000-0000-4000-8000-000000000001";
const BIZ_B = "10000000-0000-4000-8000-000000000002";
const SERVICE_A = "20000000-0000-4000-8000-000000000001";
const SERVICE_B = "20000000-0000-4000-8000-000000000002";
const STAFF_A = "30000000-0000-4000-8000-000000000001";
const STAFF_A2 = "30000000-0000-4000-8000-000000000002";
const STAFF_B = "30000000-0000-4000-8000-000000000003";
const CLIENT_A = "40000000-0000-4000-8000-000000000001";
const CLIENT_B = "40000000-0000-4000-8000-000000000002";

type BookingInput = {
  businessId?: string;
  serviceId?: string;
  staffId?: string | null;
  clientId?: string;
  startsAt: string;
  endsAt: string;
  status?: string;
};

describe.skipIf(!url)("booking constraints (Postgres)", () => {
  let pool: Pool;
  let client: PoolClient;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 1 });
    await migrate(drizzle({ client: pool }), { migrationsFolder: "drizzle" });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(
      `insert into users (id, email, name, password_hash) values ($1, 'owner@example.com', 'Owner', 'x')`,
      [OWNER],
    );
    await client.query(
      `insert into businesses (id, owner_id, name, slug, phone, neighbourhood) values
         ($1, $3, 'A', 'test-a', '0700000001', 'Kilimani'),
         ($2, $3, 'B', 'test-b', '0700000002', 'Westlands')`,
      [BIZ_A, BIZ_B, OWNER],
    );
    await client.query(
      `insert into services (id, business_id, name, duration_minutes, price_kes) values
         ($1, $3, 'Cut', 30, 500), ($2, $4, 'Cut', 30, 500)`,
      [SERVICE_A, SERVICE_B, BIZ_A, BIZ_B],
    );
    await client.query(
      `insert into staff (id, business_id, display_name) values
         ($1, $4, 'Wanjiru'), ($2, $4, 'Otieno'), ($3, $5, 'Akinyi')`,
      [STAFF_A, STAFF_A2, STAFF_B, BIZ_A, BIZ_B],
    );
    await client.query(
      `insert into clients (id, business_id, name, phone) values
         ($1, $3, 'Client A', '0711000001'), ($2, $4, 'Client B', '0711000002')`,
      [CLIENT_A, CLIENT_B, BIZ_A, BIZ_B],
    );
  });

  afterEach(async () => {
    await client.query("ROLLBACK");
    client.release();
  });

  function book(b: BookingInput) {
    return client.query<{ id: string }>(
      `insert into bookings (business_id, service_id, staff_id, client_id, starts_at, ends_at, status, price_kes)
       values ($1, $2, $3, $4, $5, $6, $7, 500) returning id`,
      [
        b.businessId ?? BIZ_A,
        b.serviceId ?? SERVICE_A,
        b.staffId === undefined ? STAFF_A : b.staffId,
        b.clientId ?? CLIENT_A,
        b.startsAt,
        b.endsAt,
        b.status ?? "confirmed",
      ],
    );
  }

  // Runs a statement expected to fail inside a savepoint so the test transaction stays usable.
  async function expectRejected(run: () => Promise<unknown>, constraint: string) {
    await client.query("SAVEPOINT attempt");
    await expect(run()).rejects.toMatchObject({ constraint });
    await client.query("ROLLBACK TO SAVEPOINT attempt");
  }

  describe("no double-booking a staff member", () => {
    it("rejects an overlapping booking for the same staff member", async () => {
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await expectRejected(
        () => book({ startsAt: "2027-01-04T10:15:00+03:00", endsAt: "2027-01-04T10:45:00+03:00" }),
        "bookings_no_staff_overlap",
      );
    });

    it("detects overlap across UTC offsets", async () => {
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T11:00:00+03:00" });
      // 07:30Z is 10:30 in Nairobi.
      await expectRejected(
        () => book({ startsAt: "2027-01-04T07:30:00Z", endsAt: "2027-01-04T08:30:00Z" }),
        "bookings_no_staff_overlap",
      );
    });

    it("allows back-to-back bookings", async () => {
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await book({ startsAt: "2027-01-04T10:30:00+03:00", endsAt: "2027-01-04T11:00:00+03:00" });
    });

    it("allows overlapping bookings for different staff or with no staff assigned", async () => {
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await book({ staffId: STAFF_A2, startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await book({ staffId: null, startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await book({ staffId: null, startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
    });

    it("frees the slot when a booking is cancelled or a no-show", async () => {
      const { rows } = await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await book({ status: "no_show", startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await client.query(`update bookings set status = 'cancelled' where id = $1`, [rows[0].id]);
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
    });

    it("rejects reinstating a cancelled booking into a taken slot", async () => {
      const { rows } = await book({
        status: "cancelled",
        startsAt: "2027-01-04T10:00:00+03:00",
        endsAt: "2027-01-04T10:30:00+03:00",
      });
      await book({ startsAt: "2027-01-04T10:00:00+03:00", endsAt: "2027-01-04T10:30:00+03:00" });
      await expectRejected(
        () => client.query(`update bookings set status = 'confirmed' where id = $1`, [rows[0].id]),
        "bookings_no_staff_overlap",
      );
    });
  });

  describe("tenant isolation", () => {
    it("rejects a booking that uses another business's service", async () => {
      await expectRejected(
        () => book({ serviceId: SERVICE_B, startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T10:30:00Z" }),
        "bookings_service_business_fk",
      );
    });

    it("rejects a booking that uses another business's staff member", async () => {
      await expectRejected(
        () => book({ staffId: STAFF_B, startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T10:30:00Z" }),
        "bookings_staff_business_fk",
      );
    });

    it("rejects a booking that uses another business's client", async () => {
      await expectRejected(
        () => book({ clientId: CLIENT_B, startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T10:30:00Z" }),
        "bookings_client_business_fk",
      );
    });

    it("clears only staff_id when the staff member is deleted", async () => {
      const { rows } = await book({ startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T10:30:00Z" });
      await client.query(`delete from staff where id = $1`, [STAFF_A]);
      const after = await client.query(`select staff_id, business_id from bookings where id = $1`, [rows[0].id]);
      expect(after.rows[0]).toEqual({ staff_id: null, business_id: BIZ_A });
    });
  });
});
