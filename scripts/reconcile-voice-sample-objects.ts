/**
 * Check or repair the reference-audio move into the voice-owned object prefix.
 * Usage:
 *   npm run check:voice-object-consistency
 *   npm run backfill:voice-sample-objects
 */
import pg from "pg";
import { getObjectStore, type ObjectStore, type ObjectStoreObject } from "../server/objectStore";

const AUDIO_EXTENSIONS = ["webm", "m4a", "wav", "ogg"] as const;

export type EnrollmentObjectRow = {
  childId: number;
  referenceAudioUrl: string | null;
  referenceObjectKey: string | null;
};

export type ReconcileSummary = {
  checked: number;
  repaired: number;
  unresolved: number;
};

function legacyKey(childId: number, extension: string): string {
  return `voice-samples/${childId}.${extension}`;
}

function voiceKey(childId: number, extension: string): string {
  return `voice/voice-samples/${childId}.${extension}`;
}

function allKeys(childId: number): string[] {
  return [
    ...AUDIO_EXTENSIONS.map((extension) => legacyKey(childId, extension)),
    ...AUDIO_EXTENSIONS.map((extension) => voiceKey(childId, extension)),
  ];
}

async function findLegacyObject(
  objectStore: ObjectStore,
  childId: number,
): Promise<{ extension: string; object: ObjectStoreObject } | null> {
  for (const extension of AUDIO_EXTENSIONS) {
    const object = await objectStore.getObject(legacyKey(childId, extension));
    if (object) return { extension, object };
  }
  return null;
}

function matchesExpectedObject(
  candidate: ObjectStoreObject | null,
  source: ObjectStoreObject,
  childId: number,
): boolean {
  return Boolean(
    candidate &&
      candidate.body.equals(source.body) &&
      candidate.contentType === source.contentType &&
      candidate.metadata?.childId === String(childId) &&
      candidate.metadata?.kind === "voice-sample",
  );
}

export async function reconcileVoiceSampleObjects(args: {
  rows: EnrollmentObjectRow[];
  objectStore: ObjectStore;
  write: boolean;
  updateObjectKey: (childId: number, key: string | null) => Promise<void>;
}): Promise<ReconcileSummary> {
  const summary: ReconcileSummary = { checked: 0, repaired: 0, unresolved: 0 };

  for (const row of args.rows) {
    summary.checked += 1;
    if (!row.referenceAudioUrl) {
      const keys = allKeys(row.childId);
      const objects = await Promise.all(keys.map((key) => args.objectStore.getObject(key)));
      const hasUnexpectedObject = objects.some(Boolean);
      if (!hasUnexpectedObject && row.referenceObjectKey === null) continue;

      if (!args.write) {
        summary.unresolved += 1;
        console.error(`DIVERGE voice sample child_id=${row.childId}: unexpected object or key`);
        continue;
      }
      await Promise.all(keys.map((key) => args.objectStore.deleteObject(key)));
      await args.updateObjectKey(row.childId, null);
      summary.repaired += 1;
      continue;
    }

    const legacy = await findLegacyObject(args.objectStore, row.childId);
    if (!legacy) {
      summary.unresolved += 1;
      console.error(`DIVERGE voice sample child_id=${row.childId}: legacy object missing`);
      continue;
    }

    const expectedKey = voiceKey(row.childId, legacy.extension);
    const namespaced = await args.objectStore.getObject(expectedKey);
    const objectMatches = matchesExpectedObject(namespaced, legacy.object, row.childId);
    const databaseKeyMatches = row.referenceObjectKey === expectedKey;
    if (objectMatches && databaseKeyMatches) continue;

    if (!args.write) {
      summary.unresolved += 1;
      console.error(`DIVERGE voice sample child_id=${row.childId}: shadow object or key mismatch`);
      continue;
    }

    if (!objectMatches) {
      await args.objectStore.putObject({
        key: expectedKey,
        body: legacy.object.body,
        contentType: legacy.object.contentType,
        metadata: { childId: String(row.childId), kind: "voice-sample" },
      });
    }
    await args.updateObjectKey(row.childId, expectedKey);
    summary.repaired += 1;
  }

  return summary;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const write = process.argv.includes("--write");
  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    const result = await client.query<{
      child_id: number;
      reference_audio_url: string | null;
      reference_object_key: string | null;
    }>(`
      SELECT child_id, reference_audio_url, reference_object_key
      FROM voice.enrollments
      ORDER BY child_id
    `);
    const rows = result.rows.map((row) => ({
      childId: row.child_id,
      referenceAudioUrl: row.reference_audio_url,
      referenceObjectKey: row.reference_object_key,
    }));
    const summary = await reconcileVoiceSampleObjects({
      rows,
      objectStore: getObjectStore(),
      write,
      updateObjectKey: async (childId, key) => {
        await client.query(
          `UPDATE voice.enrollments
           SET reference_object_key = $2, updated_at = NOW()
           WHERE child_id = $1`,
          [childId, key],
        );
      },
    });

    console.log(
      `voice object reconciliation checked=${summary.checked} repaired=${summary.repaired} unresolved=${summary.unresolved}`,
    );
    if (summary.unresolved > 0) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1]?.includes("reconcile-voice-sample-objects");
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
