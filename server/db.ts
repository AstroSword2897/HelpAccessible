import { drizzle } from "drizzle-orm/node-postgres";
import { installQueryErrorPrivacy } from "./storage/db/queryErrorPrivacy";
import pg from "pg";
import { sql } from "drizzle-orm";
import * as schema from "@shared/schema";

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

// Query parameters never leave the database layer in an error message (SEC-07; drizzle 0.44+ includes them).
installQueryErrorPrivacy();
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
// Task (PR #307): drizzle-orm 0.45.4 with error-code and query-parameter safety.
