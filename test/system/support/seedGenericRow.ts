/**
 * Inserts one row into any table by reading its columns from information_schema and filling every
 * required column with a type-appropriate value (S3-3 system tests). Callers override the columns
 * that matter (owner ids); `overrides` per table cover CHECK constraints a generic value can't meet.
 * Run on a connection with session_replication_role = replica so foreign keys don't need parents.
 */
import type { PoolClient } from "pg";

type ColumnInfo = {
  column_name: string;
  data_type: string;
  udt_name: string;
  udt_schema: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
  is_identity: "YES" | "NO";
  is_generated: "ALWAYS" | "NEVER";
};

export async function seedGenericRow(
  client: PoolClient,
  schema: string,
  table: string,
  values: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { rows: cols } = await client.query<ColumnInfo>(
    `SELECT column_name, data_type, udt_name, udt_schema, is_nullable, column_default, is_identity, is_generated
     FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`,
    [schema, table],
  );
  const names: string[] = [];
  const params: unknown[] = [];
  for (const c of cols) {
    if (c.is_generated === "ALWAYS" || c.is_identity === "YES") continue;
    if (c.column_name in values) {
      names.push(c.column_name);
      params.push(values[c.column_name]);
      continue;
    }
    if (c.is_nullable === "YES" || c.column_default !== null) continue;
    names.push(c.column_name);
    params.push(await fillValue(client, c));
  }
  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const quoted = names.map((n) => `"${n}"`).join(", ");
  const sql = names.length
    ? `INSERT INTO "${schema}"."${table}" (${quoted}) VALUES (${placeholders}) RETURNING *`
    : `INSERT INTO "${schema}"."${table}" DEFAULT VALUES RETURNING *`;
  const { rows } = await client.query(sql, params);
  return rows[0] as Record<string, unknown>;
}

async function fillValue(client: PoolClient, c: ColumnInfo): Promise<unknown> {
  switch (c.data_type) {
    case "integer":
    case "bigint":
    case "smallint":
      return 1;
    case "numeric":
    case "double precision":
    case "real":
      return 0;
    case "boolean":
      return false;
    case "text":
    case "character varying":
      // Unique per row: some text columns carry unique indexes (token hashes, provider ids).
      return `x-${(await client.query<{ u: string }>("SELECT gen_random_uuid()::text AS u")).rows[0].u}`;
    case "character":
      return "x";
    case "uuid":
      return (await client.query<{ u: string }>("SELECT gen_random_uuid()::text AS u")).rows[0].u;
    case "jsonb":
    case "json":
      return {};
    case "date":
    case "timestamp with time zone":
    case "timestamp without time zone":
      return new Date().toISOString();
    case "ARRAY":
      return [];
    case "bytea":
      return Buffer.from([0x00, 0x00, 0x00, 0x00]);
    case "USER-DEFINED": {
      const { rows } = await client.query<{ label: string }>(
        `SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = $1 AND n.nspname = $2
         ORDER BY e.enumsortorder LIMIT 1`,
        [c.udt_name, c.udt_schema],
      );
      if (!rows[0]) throw new Error(`No enum labels for ${c.udt_schema}.${c.udt_name}`);
      return rows[0].label;
    }
    default:
      throw new Error(`seedGenericRow: no filler for ${c.data_type} (${c.column_name})`);
  }
}
