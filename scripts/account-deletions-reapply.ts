/**
 * S3-4: re-applies account deletions AFTER a database restore, before the restored database takes
 * traffic (deploy/runbooks/account-deletion-restore.md). Merges the exported tombstones, moves the id
 * sequences past every deleted id, and deletes each listed account again from every store (rows, objects,
 * voice embeddings, sessions). Idempotent. Exits non-zero if anything fails; re-run it until it passes.
 *
 * Usage: DATABASE_URL=<the restored database> npx tsx scripts/account-deletions-reapply.ts --in <file>
 * Needs the app's normal environment (object store, voice service, session store) so every store is reached.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { pool } from "../server/db";
import { storage } from "../server/storage";
import { reapplyAccountDeletions } from "../server/accountDeletion/restoreReapply";

const exportSchema = z.array(
  z.object({
    accountId: z.number().int().positive(),
    childIds: z.array(z.number().int().positive()),
    deletedAt: z.coerce.date(),
    reason: z.enum(["user_request", "operator"]),
  }),
);

async function main(): Promise<void> {
  const at = process.argv.indexOf("--in");
  const file = at > 0 ? process.argv[at + 1] : undefined;
  if (!file) throw new Error("usage: account-deletions-reapply.ts --in <file>");
  if (!pool) throw new Error("DATABASE_URL is required");
  const exported = exportSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const result = await reapplyAccountDeletions(pool, storage, exported);
  console.log(
    `account-deletions-reapply: merged ${result.merged}, re-deleted ${result.redeleted.length}, ` +
      `skipped ${result.skippedNewer.length} account(s) created after their tombstone, ` +
      `unknown age ${result.skippedUnknownAge.length} (empty created_at: review by hand, never deleted)`,
  );
  if (result.skippedNewer.length > 0) console.log(`skipped account ids: ${result.skippedNewer.join(", ")}`);
  if (result.skippedUnknownAge.length > 0) console.log(`unknown-age account ids: ${result.skippedUnknownAge.join(", ")}`);
}

main()
  .catch((err) => {
    console.error(`account-deletions-reapply: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => pool?.end());
