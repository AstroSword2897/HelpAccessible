#!/usr/bin/env npx tsx
/**
 * Generate JSON Schema snapshots from Zod wire schemas.
 * Source of truth remains Zod; JSON Schema is a CI floor (see docs/SERVICE_CONTRACTS.md).
 *
 * Usage: npx tsx scripts/generate-contracts.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zodToJsonSchema } from "zod-to-json-schema";
import { AUXEL_EVENT_TYPES, auxelEventSchema } from "../shared/events/schemas";
import { behaviorRecommendationsSchema } from "../shared/behavior/recommendations";
import { outcomeResponseSchema } from "../shared/behavior/phase3Schemas";
import { crisisEventListResponseSchema } from "../shared/behavior/phase4Schemas";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

export type ContractArtifact = {
  relPath: string;
  contents: unknown;
};

/** Build contract objects in memory (no disk writes). */
export function buildContractArtifacts(): ContractArtifact[] {
  return [
    {
      relPath: "contracts/events/auxelEvent.schema.json",
      contents: {
        $schema: "http://json-schema.org/draft-07/schema#",
        ...zodToJsonSchema(auxelEventSchema, {
          name: "AuxelEvent",
          $refStrategy: "none",
        }),
      },
    },
    {
      relPath: "contracts/events/auxelEventTypes.json",
      contents: {
        $comment:
          "Mirror of AUXEL_EVENT_TYPES — regenerate via npm run contracts:generate",
        types: [...AUXEL_EVENT_TYPES],
      },
    },
    {
      relPath: "contracts/http/behaviorRecommendations.schema.json",
      contents: {
        $schema: "http://json-schema.org/draft-07/schema#",
        ...zodToJsonSchema(behaviorRecommendationsSchema, {
          name: "BehaviorRecommendations",
          $refStrategy: "none",
        }),
      },
    },
    {
      relPath: "contracts/http/outcomeResponse.schema.json",
      contents: {
        $schema: "http://json-schema.org/draft-07/schema#",
        ...zodToJsonSchema(outcomeResponseSchema, {
          name: "OutcomeResponse",
          $refStrategy: "none",
        }),
      },
    },
    {
      relPath: "contracts/http/crisisEventListResponse.schema.json",
      contents: {
        $schema: "http://json-schema.org/draft-07/schema#",
        ...zodToJsonSchema(crisisEventListResponseSchema, {
          name: "CrisisEventListResponse",
          $refStrategy: "none",
        }),
      },
    },
  ];
}

/** Stable stringify for on-disk and drift comparison. */
export function serializeContract(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Write all contract artifacts under contracts/. */
export function generateContractArtifacts(): ContractArtifact[] {
  const files = buildContractArtifacts();
  for (const file of files) {
    const abs = path.join(root, file.relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, serializeContract(file.contents));
  }
  return files;
}

const isMain =
  process.argv[1] != null &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const files = generateContractArtifacts();
  console.log(`Wrote ${files.length} contract files:`);
  for (const f of files) console.log(`  ${f.relPath}`);
}
