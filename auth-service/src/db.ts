import pg from "pg";

const { Pool } = pg;

export const isDatabaseConfigured = Boolean(process.env.DATABASE_URL?.trim());

export const pool = isDatabaseConfigured
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
  : null;

// As in the monolith (server/db.ts): an idle connection ended by Postgres must not exit the process.
pool?.on("error", (err: Error & { code?: string }) => {
  console.warn(JSON.stringify({ event_type: "db_pool_idle_client_error", code: err.code ?? null, errorType: err.name }));
});

export type Queryable = {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    queryText: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
};

export async function pingDatabase(): Promise<boolean> {
  if (!pool) return false;
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
