/**
 * S3-4: exports the account-deletion tombstones BEFORE a database restore
 * (deploy/runbooks/account-deletion-restore.md). The restored backup may predate some deletions, so this
 * file is what account-deletions-reapply.ts merges back. Integer ids and timestamps only.
 *
 * Usage: DATABASE_URL=<the database being replaced> npx tsx scripts/account-deletions-export.ts --out <file>
 */
import { writeFileSync } from "node:fs";
import { pool } from "../server/db";
import { exportAccountDeletions } from "../server/accountDeletion/restoreReapply";

async function main(): Promise<void> {
  const at = process.argv.indexOf("--out");
  const out = at > 0 ? process.argv[at + 1] : undefined;
  if (!out) throw new Error("usage: account-deletions-export.ts --out <file>");
  if (!pool) throw new Error("DATABASE_URL is required");
  const records = await exportAccountDeletions(pool);
  writeFileSync(out, `${JSON.stringify(records, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  console.log(`account-deletions-export: ${records.length} tombstone(s) written to ${out}`);
}

main()
  .catch((err) => {
    console.error(`account-deletions-export: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool?.end());
