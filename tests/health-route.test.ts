import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The route imports the shared pool from "@/db"; replace it so the tests never
// open a real Postgres connection.
const { connect } = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("@/db", () => ({ pool: { connect } }));

import { GET } from "@/app/api/health/route";

type FakeClient = {
  query: ReturnType<typeof vi.fn>;
  release: ReturnType<typeof vi.fn>;
};

function makeClient(query: (sql: string) => Promise<unknown>): FakeClient {
  return { query: vi.fn(query), release: vi.fn() };
}

beforeEach(() => {
  connect.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/health", () => {
  it("returns 200 and returns a healthy client to the pool", async () => {
    const client = makeClient(async () => ({ rows: [] }));
    connect.mockResolvedValue(client);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    // A completed probe resets statement_timeout and is reusable (release(false)).
    expect(client.query).toHaveBeenCalledWith("SET statement_timeout = 5000");
    expect(client.query).toHaveBeenCalledWith("select 1");
    expect(client.query).toHaveBeenCalledWith("RESET statement_timeout");
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it("returns 503 and destroys the client when a query fails", async () => {
    const client = makeClient(async () => {
      throw new Error("boom");
    });
    connect.mockResolvedValue(client);

    const res = await GET();

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
    // A failed probe may leave a query pending, so the client is destroyed.
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("returns 503 and destroys the client when statement_timeout cannot be reset", async () => {
    const client = makeClient(async (sql) => {
      if (sql.includes("RESET")) throw new Error("reset failed");
      return { rows: [] };
    });
    connect.mockResolvedValue(client);

    const res = await GET();

    // The probe itself succeeded, but the client is not safe to reuse, so the
    // check fails rather than reporting a healthy client to the platform.
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("returns 503 without a client when the pool cannot hand one out", async () => {
    connect.mockRejectedValue(new Error("no connection"));

    const res = await GET();

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("times out a stalled query and destroys the client", async () => {
    vi.useFakeTimers();
    const client = makeClient(() => new Promise<never>(() => {}));
    connect.mockResolvedValue(client);

    const pending = GET();
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await pending;

    expect(res.status).toBe(503);
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("times out a stalled connect and returns 503", async () => {
    vi.useFakeTimers();
    connect.mockReturnValue(new Promise<never>(() => {}));

    const pending = GET();
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await pending;

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });

  it("destroys a client that connects after the deadline", async () => {
    vi.useFakeTimers();
    const lateClient = makeClient(async () => ({ rows: [] }));
    let resolveConnect!: (client: FakeClient) => void;
    connect.mockReturnValue(
      new Promise<FakeClient>((resolve) => {
        resolveConnect = resolve;
      }),
    );

    const pending = GET();
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await pending;

    expect(res.status).toBe(503);

    // The connect eventually completes after the timeout; the late client must
    // be destroyed so it doesn't leak a pool slot.
    resolveConnect(lateClient);
    await Promise.resolve();
    await Promise.resolve();

    expect(lateClient.release).toHaveBeenCalledWith(true);
  });
});