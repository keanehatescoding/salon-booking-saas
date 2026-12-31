import type { PoolClient } from "pg";
import { pool } from "@/db";

// The platform's health check (`.railway/railway.ts` -> healthcheck) calls this.
// It asks Postgres as well, so a bad or unreachable DATABASE_URL fails the
// deploy rather than going live and then 500ing on every request.
export const dynamic = "force-dynamic";

const DEADLINE_MS = 5_000;

// statement_timeout bounds server-side execution, but the client can still
// wait forever for response packets. Bound each await independently.
function withDeadline<T>(promise: Promise<T>): Promise<T> {
  // Attach a no-op handler so a promise that rejects after we've already
  // timed out (e.g. when the client is destroyed) can't become an unhandled
  // rejection and crash the process.
  promise.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("health probe timed out")), DEADLINE_MS);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function GET() {
  let client: PoolClient | undefined;
  let reusable = false;
  try {
    const pendingConnect = pool.connect();
    // If the deadline wins below, a connect that resolves later must still be
    // destroyed so it doesn't leak a pool slot. withDeadline() also attaches a
    // no-op rejection handler to prevent an unhandled rejection.
    try {
      client = await withDeadline(pendingConnect);
    } catch (err) {
      void pendingConnect.then((late) => late.release(true)).catch(() => {});
      throw err;
    }
    // connectionTimeoutMillis covers connection setup; the statement timeout
    // covers execution on this checked-out session. Reset it before the client
    // goes back to the pool so a later application query isn't cancelled at
    // 5s. A failed reset makes the client unsafe to reuse and fails the probe.
    await withDeadline(client.query("SET statement_timeout = 5000"));
    await withDeadline(client.query("select 1"));
    await withDeadline(client.query("RESET statement_timeout"));
    reusable = true;
    return Response.json({ ok: true });
  } catch (err) {
    // Log the cause but keep the response minimal: the platform only needs to
    // know whether the database answered.
    console.error("Health check failed: the database didn't answer", err);
    return Response.json({ ok: false }, { status: 503 });
  } finally {
    // Reuse the client only after a probe and reset both completed. A failed
    // or timed-out query can leave something pending, so destroy that client.
    if (client) {
      client.release(!reusable);
    }
  }
}
