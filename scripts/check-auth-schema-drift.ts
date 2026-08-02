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

type ColMeta = { name: string; dataType: string; notNull: boolean; hasDefault: boolean };

function summarize(table: Parameters<typeof getTableColumns>[0]): ColMeta[] {
  const cols = getTableColumns(table);
  return Object.values(cols)
    .map((c) => ({
      name: c.name,
      dataType: String(c.dataType),
      notNull: Boolean(c.notNull),
      hasDefault: Boolean(c.hasDefault),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function assertSame(label: string, publicCols: ColMeta[], authCols: ColMeta[]): string[] {
  const errors: string[] = [];
  const pubMap = new Map(publicCols.map((c) => [c.name, c]));
  const authMap = new Map(authCols.map((c) => [c.name, c]));

  for (const name of new Set([...pubMap.keys(), ...authMap.keys()])) {
    const p = pubMap.get(name);
    const a = authMap.get(name);
    if (!p) {
      errors.push(`${label}: auth has extra column ${name}`);
      continue;
    }
    if (!a) {
      errors.push(`${label}: auth missing column ${name}`);
      continue;
    }
    if (p.dataType !== a.dataType || p.notNull !== a.notNull) {
      errors.push(
        `${label}.${name}: public=${JSON.stringify(p)} auth=${JSON.stringify(a)}`,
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
    console.error("auth schema drift FAIL:");
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log("auth schema drift OK");
}

const isMain = process.argv[1]?.includes("check-auth-schema-drift");
if (isMain) {
  main();
}
