/**
 * CI check: public vs auth Drizzle column maps must stay in sync for dual-write tables.
 * Run: npm run check:auth-schema-drift
 */
import { getTableColumns } from "drizzle-orm";
import {
  authSessions,
  authTherapistChildLinks,
  authTherapistInvites,
  authUsers,
} from "../shared/authSchema";
import {
  sessions,
  therapistChildLinks,
  therapistInvites,
  users,
} from "../shared/schema";

type ColMeta = { name: string; dataType: string; notNull: boolean };

const FIX_HINT =
  "Fix: update shared/identityTableColumns.ts factories, then rebuild both public (shared/schema.ts) and auth (shared/authSchema.ts) table defs.";

function summarize(table: Parameters<typeof getTableColumns>[0]): ColMeta[] {
  const cols = getTableColumns(table);
  return Object.values(cols)
    .map((c) => ({
      name: c.name,
      dataType: String(c.dataType),
      notNull: Boolean(c.notNull),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function formatSide(side: "public" | "auth", col: ColMeta | undefined): string {
  if (!col) return `${side}=(missing)`;
  return `${side}=(dataType=${col.dataType}, notNull=${col.notNull})`;
}

function assertSame(table: string, publicCols: ColMeta[], authCols: ColMeta[]): string[] {
  const errors: string[] = [];
  const pubMap = new Map(publicCols.map((c) => [c.name, c]));
  const authMap = new Map(authCols.map((c) => [c.name, c]));

  for (const column of new Set([...pubMap.keys(), ...authMap.keys()])) {
    const p = pubMap.get(column);
    const a = authMap.get(column);
    if (!p || !a || p.dataType !== a.dataType || p.notNull !== a.notNull) {
      errors.push(
        `table=${table} column=${column} ${formatSide("public", p)} ${formatSide("auth", a)}. ${FIX_HINT}`,
      );
    }
  }
  return errors;
}

export function collectAuthSchemaDriftErrors(): string[] {
  return [
    ...assertSame("users", summarize(users), summarize(authUsers)),
    ...assertSame("sessions", summarize(sessions), summarize(authSessions)),
    ...assertSame("therapist_invites", summarize(therapistInvites), summarize(authTherapistInvites)),
    ...assertSame(
      "therapist_child_links",
      summarize(therapistChildLinks),
      summarize(authTherapistChildLinks),
    ),
  ];
}

function main(): void {
  const errors = collectAuthSchemaDriftErrors();
  if (errors.length) {
    console.error("schema-drift FAIL (public vs auth identity columns):");
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log("schema-drift OK (public vs auth identity columns)");
}

const isMain = process.argv[1]?.includes("check-auth-schema-drift");
if (isMain) {
  main();
}
