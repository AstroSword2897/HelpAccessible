/** @vitest-environment node */
/**
 * D5 (docs/backlog/D5-drizzle-constraint-parity.md): every constraint migration 090 restores is declared in the
 * Drizzle schema too, under the same name, so `db:push` creates it and never drops it. This reads 090's own list, so a
 * constraint added to 090 must be declared here as well. The exact SQL definitions are compared on Postgres by the
 * local harness (`check-d5.sh`); this checks names and shapes without a database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

const MIGRATION = path.resolve(__dirname, "../migrations/090_restore_migration_constraints.sql");
const ROW = /^\s*\('public\.([^']+)', '([^']+)', '((?:[^']|'')+)', (?:NULL|'(?:[^']|'')+')\),?$/;
const D2_UNIQUE = { table: "therapist_child_links", name: "therapist_child_links_therapist_id_child_id_key", columns: ["therapist_id", "child_id"] };

function restored(): Array<{ table: string; name: string; def: string }> {
  return readFileSync(MIGRATION, "utf8")
    .split("\n")
    .map((line) => ROW.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ table: m[1], name: m[2], def: m[3].replace(/''/g, "'") }));
}

/** The public table Drizzle declares under this SQL name. */
function drizzleTable(name: string) {
  for (const value of Object.values(schema)) {
    if (!(value instanceof PgTable)) continue;
    const config = getTableConfig(value);
    if ((config.schema ?? "public") === "public" && config.name === name) return config;
  }
  throw new Error(`no Drizzle table for public.${name}`);
}

const FK = /^FOREIGN KEY \((\w+)\) REFERENCES (\w+)\((\w+)\)(?: ON DELETE (CASCADE|SET NULL))?$/;

describe("Drizzle declares every constraint 090 restores (D5)", () => {
  const rows = restored();

  it("reads 090's 55 restored constraints", () => {
    expect(rows).toHaveLength(55);
  });

  it.each(rows.filter((r) => r.def.startsWith("CHECK")).map((r) => [r.name, r] as const))("declares CHECK %s", (_name, row) => {
    const checks = drizzleTable(row.table).checks.map((c) => c.name);
    expect(checks).toContain(row.name);
  });

  it.each(rows.filter((r) => r.def.startsWith("FOREIGN KEY")).map((r) => [r.name, r] as const))("declares key %s with its column, target and delete action", (_name, row) => {
    const [, column, refTable, refColumn, onDelete] = FK.exec(row.def)!;
    const fk = drizzleTable(row.table).foreignKeys.find((f) => f.getName() === row.name);
    expect(fk, `${row.name} is not declared`).toBeDefined();
    const ref = fk!.reference();
    expect(ref.columns.map((c) => c.name)).toEqual([column]);
    expect(getTableConfig(ref.foreignTable).name).toBe(refTable);
    expect(ref.foreignColumns.map((c) => c.name)).toEqual([refColumn]);
    expect(fk!.onDelete ?? "no action").toBe(onDelete ? onDelete.toLowerCase() : "no action");
  });

  it("declares the D2 UNIQUE (therapist_id, child_id) on therapist_child_links", () => {
    const unique = drizzleTable(D2_UNIQUE.table).uniqueConstraints.find((u) => u.getName() === D2_UNIQUE.name);
    expect(unique, `${D2_UNIQUE.name} is not declared`).toBeDefined();
    expect(unique!.columns.map((c) => c.name)).toEqual(D2_UNIQUE.columns);
  });
});
