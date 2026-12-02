import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { sql } from "drizzle-orm";
import * as schema from "@shared/schema";
import { logger } from "./log";

const { Pool } = pg;

export const isDatabaseConfigured = Boolean(process.env.DATABASE_URL);

export const pool = isDatabaseConfigured
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    })
  : null;

// Postgres ending an idle pooled connection (57P01 on a restart, failover or pg_terminate_backend) makes pg emit
// "error" on the pool. Unhandled, it exits the process. The pool already drops the broken client and opens a new one
// on the next query, so log it (code only: never the connection string) and keep serving.
pool?.on("error", (err: Error & { code?: string }) => {
  logger.warn({ event_type: "db_pool_idle_client_error", code: err.code ?? null, errorType: err.name }, "idle database connection closed; the pool will reconnect");
});

export const db = pool ? drizzle(pool, { schema }) : null;

/** Run once at startup to verify the database is reachable. */
export async function checkDatabase(): Promise<boolean> {
  if (!db) return false;
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}